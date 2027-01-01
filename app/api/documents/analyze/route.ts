import { NextResponse } from 'next/server';
import { inflateRawSync } from 'node:zlib';
import { saveGenerationForCurrentUser } from '@/lib/server-auth';
import { generateGeminiContentWithFallback, generateForTask, AIProvidersUnavailableError } from '@/lib/ai-provider';
import { refundCredit, reserveCreditForCurrentUser, type CreditReservation } from '@/lib/server-credits';

export const runtime = 'nodejs';
export const maxDuration = 90;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

function extractDocxText(buffer: Buffer) {
  // Use the ZIP central directory so Word files using data descriptors work.
  const centralSignature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let offset = buffer.indexOf(centralSignature);
  let documentXml: Buffer | null = null;
  while (offset >= 0 && offset + 46 <= buffer.length) {
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const fileNameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + fileNameLength);
    if (name === 'word/document.xml') {
      if (uncompressedSize > 12 * 1024 * 1024 || compressedSize > buffer.length) throw new Error('The Word document is too large to process.');
      if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) break;
      const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) break;
      const compressed = buffer.subarray(dataStart, dataEnd);
      if (method === 0) documentXml = compressed;
      else if (method === 8) documentXml = inflateRawSync(compressed, { maxOutputLength: 12 * 1024 * 1024 });
      break;
    }
    offset = buffer.indexOf(centralSignature, offset + 46 + fileNameLength + extraLength + commentLength);
  }
  if (!documentXml) throw new Error('Could not read the Word document. Please save it as a standard .docx file and try again.');
  const xml = documentXml.toString('utf8')
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
  return xml.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function POST(request: Request) {
  let reservation: CreditReservation | null = null;
  try {
    const form = await request.formData();
    const file = form.get('file');
    const question = String(form.get('question') || 'Summarize this document and extract its key points.').trim();
    if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a document to analyze.' }, { status: 400 });
    if (file.size < 1 || file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'Document must be smaller than 8 MB.' }, { status: 400 });
    if (!question || question.length > 2000) return NextResponse.json({ error: 'Keep your question under 2,000 characters.' }, { status: 400 });
    const extension = file.name.toLowerCase().split('.').pop() || '';
    const supported = ['pdf', 'docx', 'txt', 'md', 'csv'];
    if (!supported.includes(extension)) return NextResponse.json({ error: 'Supported formats: PDF, Word (.docx), TXT, Markdown and CSV.' }, { status: 400 });
    if (extension === 'pdf' && file.type !== 'application/pdf') return NextResponse.json({ error: 'The selected PDF file has an invalid content type.' }, { status: 400 });
    if (extension === 'docx' && file.type && !['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream'].includes(file.type)) return NextResponse.json({ error: 'The selected Word file has an invalid content type.' }, { status: 400 });

    try {
      reservation = await reserveCreditForCurrentUser();
    } catch (error) {
      const issue = error instanceof Error ? error.message : 'Could not reserve an AI credit.';
      const status = (error as Error & { code?: string }).code === 'insufficient_credits' ? 402 : 503;
      return NextResponse.json({ error: issue }, { status });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const instruction = `Analyze the attached document. Answer the user's request accurately, cite page numbers when possible, distinguish facts from inference, and say when information is not present. Document name: ${file.name}. User request: ${question}`;
    let parts: any[];
    if (extension === 'pdf') {
      parts = [{ text: instruction }, { inline_data: { mime_type: 'application/pdf', data: bytes.toString('base64') } }];
    } else {
      let text = extension === 'docx' ? extractDocxText(bytes) : bytes.toString('utf8');
      if (!text.trim()) {
        await refundCredit(reservation); reservation = null;
        return NextResponse.json({ error: 'This document appears to be empty or contains no readable text.' }, { status: 400 });
      }
      if (text.length > 100000) text = text.slice(0, 100000) + '\n[Document text truncated at 100,000 characters]';
      parts = [{ text: `${instruction}\n\n--- DOCUMENT CONTENT ---\n${text}\n--- END DOCUMENT ---` }];
    }
    let providerName = 'gemini';
    const aiResult = extension === 'pdf'
      ? await generateGeminiContentWithFallback([{ parts }], 4096, process.env.GEMINI_DOCUMENT_MODEL)
      : await generateForTask('document_text', String(parts[0]?.text || ''), 'Analyze the supplied document text accurately. Follow the user request, distinguish facts from inference, cite section headings or page references only when supplied, and do not invent missing content.', 4096);
    if (extension !== 'pdf' && 'provider' in aiResult) providerName = aiResult.provider;
    const result = aiResult.text;
    await saveGenerationForCurrentUser('document', `${file.name} — ${question}`, result);
    return NextResponse.json({ result, fileName: file.name, credits: null, aiProvider: { provider: providerName, model: aiResult.model, latencyMs: aiResult.latencyMs, usage: aiResult.usage, estimatedCostUsd: aiResult.estimatedCostUsd } });
  } catch (error) {
    await refundCredit(reservation);
    console.error('Document analysis route error:', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    const invalidWord = error instanceof Error && (error.message.startsWith('Could not read the Word') || error.message.startsWith('The Word document'));
    const unavailable = error instanceof AIProvidersUnavailableError;
    const message = invalidWord ? error.message : unavailable ? error.message : timedOut ? 'Document analysis took too long.' : 'Could not analyze this document. Please try again.';
    return NextResponse.json({ error: message }, { status: invalidWord ? 400 : unavailable ? 503 : timedOut ? 504 : 500 });
  }
}
