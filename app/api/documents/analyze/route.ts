import { after, NextResponse } from 'next/server';
import { saveGenerationForCurrentUser } from '@/lib/server-auth';
import { refundCredit, reserveCreditForCurrentUser, type CreditReservation } from '@/lib/server-credits';
import { notifyAdminOfPrompt } from '@/lib/server-notifications';

export const runtime = 'nodejs';
export const maxDuration = 90;

export async function POST(request: Request) {
  let reservation: CreditReservation | null = null;
  try {
    const form = await request.formData();
    const file = form.get('file');
    const question = String(form.get('question') || 'Summarize this document and extract its key points.').trim();
    if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a PDF file to analyze.' }, { status: 400 });
    if (file.type !== 'application/pdf' || !file.name.toLowerCase().endsWith('.pdf')) return NextResponse.json({ error: 'Only PDF files are supported.' }, { status: 400 });
    if (file.size < 1 || file.size > 8 * 1024 * 1024) return NextResponse.json({ error: 'PDF must be smaller than 8 MB.' }, { status: 400 });
    if (!question || question.length > 2000) return NextResponse.json({ error: 'Keep your question under 2,000 characters.' }, { status: 400 });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'Document analysis is not configured.' }, { status: 503 });

    try {
      reservation = await reserveCreditForCurrentUser();
    } catch (error) {
      const issue = error instanceof Error ? error.message : 'Could not reserve an AI credit.';
      const status = (error as Error & { code?: string }).code === 'insufficient_credits' ? 402 : 503;
      return NextResponse.json({ error: issue }, { status });
    }

    after(() => notifyAdminOfPrompt('pdf', `PDF: ${file.name}\n${question}`));
    const bytes = Buffer.from(await file.arrayBuffer());
    const model = process.env.GEMINI_DOCUMENT_MODEL || 'gemini-3.1-flash-lite';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [
          { text: `Analyze the attached PDF. Answer the user's request accurately, cite page numbers when possible, distinguish facts from inference, and say when information is not present. User request: ${question}` },
          { inline_data: { mime_type: 'application/pdf', data: bytes.toString('base64') } }
        ] }],
        generationConfig: { maxOutputTokens: 4096 }
      }),
      signal: AbortSignal.timeout(75000),
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      await refundCredit(reservation); reservation = null;
      console.error('Gemini PDF analysis failed:', response.status, data);
      return NextResponse.json({ error: data?.error?.message || 'The document could not be analyzed.' }, { status: response.status >= 500 ? 503 : response.status });
    }
    const result = (data?.candidates?.[0]?.content?.parts || []).map((part: any) => part?.text || '').join('\n').trim();
    if (!result) {
      await refundCredit(reservation); reservation = null;
      return NextResponse.json({ error: 'The model returned no document analysis. Your credit was refunded.' }, { status: 502 });
    }
    await saveGenerationForCurrentUser('pdf', `PDF: ${file.name} — ${question}`, result);
    return NextResponse.json({ result, credits: reservation ? { remaining: reservation.creditsRemaining, plan: reservation.plan } : null });
  } catch (error) {
    await refundCredit(reservation);
    console.error('PDF analysis route error:', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return NextResponse.json({ error: timedOut ? 'Document analysis took too long.' : 'Could not analyze this PDF. Please try again.' }, { status: timedOut ? 504 : 500 });
  }
}
