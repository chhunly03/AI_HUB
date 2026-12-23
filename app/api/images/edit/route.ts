import { after, NextResponse } from 'next/server';
import { getCurrentUser, saveGenerationForCurrentUser } from '@/lib/server-auth';
import { refundCredit, reserveCreditForCurrentUser, type CreditReservation } from '@/lib/server-credits';
import { notifyAdminOfPrompt } from '@/lib/server-notifications';

export const runtime = 'nodejs';
export const maxDuration = 90;

export async function POST(request: Request) {
  let reservation: CreditReservation | null = null;
  try {
    const form = await request.formData();
    const file = form.get('image');
    const prompt = String(form.get('prompt') || '').trim();
    if (!(file instanceof File)) return NextResponse.json({ error: 'Choose an image to edit.' }, { status: 400 });
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return NextResponse.json({ error: 'Use a PNG, JPEG or WebP image.' }, { status: 400 });
    if (file.size < 1 || file.size > 6 * 1024 * 1024) return NextResponse.json({ error: 'Image must be smaller than 6 MB.' }, { status: 400 });
    if (!prompt || prompt.length > 2000) return NextResponse.json({ error: 'Describe the edit (up to 2,000 characters).' }, { status: 400 });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'Image editing is not configured.' }, { status: 503 });

    try {
      reservation = await reserveCreditForCurrentUser();
    } catch (error) {
      const issue = error instanceof Error ? error.message : 'Could not reserve an AI credit.';
      const status = (error as Error & { code?: string }).code === 'insufficient_credits' ? 402 : 503;
      return NextResponse.json({ error: issue }, { status });
    }

    after(() => notifyAdminOfPrompt('image-edit', prompt));
    const bytes = Buffer.from(await file.arrayBuffer());
    const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [
          { text: `Edit the supplied image according to these instructions: ${prompt}. Preserve the main subject and any details not explicitly requested to change. Return the edited image, not a description.` },
          { inline_data: { mime_type: file.type, data: bytes.toString('base64') } }
        ] }],
        generationConfig: { responseModalities: ['IMAGE', 'TEXT'] }
      }),
      signal: AbortSignal.timeout(75000),
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      await refundCredit(reservation); reservation = null;
      console.error('Gemini image edit failed:', response.status, data);
      return NextResponse.json({ error: data?.error?.message || 'The image could not be edited.' }, { status: response.status >= 500 ? 503 : response.status });
    }
    const parts = data?.candidates?.flatMap((candidate: any) => candidate?.content?.parts || []) || [];
    const imagePart = parts.find((part: any) => part?.inlineData?.data || part?.inline_data?.data);
    const imageData = imagePart?.inlineData || imagePart?.inline_data;
    const mime = imageData?.mimeType || imageData?.mime_type;
    if (!imageData?.data || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      await refundCredit(reservation); reservation = null;
      const text = parts.map((part: any) => part?.text || '').filter(Boolean).join(' ');
      return NextResponse.json({ error: text || 'The model returned no edited image. Your credit was refunded.' }, { status: 502 });
    }
    const user = await getCurrentUser();
    if (user) await saveGenerationForCurrentUser('image-edit', prompt, '[Edited image returned to the current session]');
    return NextResponse.json({
      image: `data:${mime};base64,${imageData.data}`,
      mimeType: mime,
      credits: reservation ? { remaining: reservation.creditsRemaining, plan: reservation.plan } : null
    });
  } catch (error) {
    await refundCredit(reservation);
    console.error('Image edit route error:', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return NextResponse.json({ error: timedOut ? 'Image editing took too long.' : 'Could not edit this image. Please try again.' }, { status: timedOut ? 504 : 500 });
  }
}
