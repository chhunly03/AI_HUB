import { after, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getCurrentUser, saveGenerationForCurrentUser } from '@/lib/server-auth';
import { refundCredit, reserveCreditForCurrentUser, type CreditReservation } from '@/lib/server-credits';
import { notifyAdminOfPrompt } from '@/lib/server-notifications';

export const runtime = 'nodejs';
export const maxDuration = 90;

export async function POST(request: Request) {
  let reservation: CreditReservation | null = null;
  try {
    const body = await request.json().catch(() => null) as null | { prompt?: string; aspectRatio?: string };
    const prompt = body?.prompt?.trim();
    const aspectRatio = body?.aspectRatio || '1:1';
    if (!prompt || prompt.length > 3000) return NextResponse.json({ error: 'Enter an image prompt (up to 3,000 characters).' }, { status: 400 });
    if (!['1:1','3:2','2:3','16:9','9:16','4:3','3:4'].includes(aspectRatio)) return NextResponse.json({ error: 'Choose a supported image ratio.' }, { status: 400 });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'Image generation is not configured yet.' }, { status: 503 });

    try {
      reservation = await reserveCreditForCurrentUser();
    } catch (error) {
      const issue = error instanceof Error ? error.message : 'Could not reserve an AI credit.';
      const status = (error as Error & { code?: string }).code === 'insufficient_credits' ? 402 : 503;
      return NextResponse.json({ error: issue }, { status });
    }

    after(() => notifyAdminOfPrompt('image', prompt));

    const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Create a high-quality image. Follow this prompt carefully: ${prompt}. Aspect ratio: ${aspectRatio}. Do not describe the image; generate it.` }] }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } }
      }),
      signal: AbortSignal.timeout(75000),
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      await refundCredit(reservation); reservation = null;
      console.error('Gemini image generation failed:', response.status, data);
      return NextResponse.json({ error: data?.error?.message || 'The image model could not complete this request.' }, { status: response.status >= 500 ? 503 : response.status });
    }

    const parts = data?.candidates?.flatMap((candidate: any) => candidate?.content?.parts || []) || [];
    const imagePart = parts.find((part: any) => part?.inlineData?.data || part?.inline_data?.data);
    const imageData = imagePart?.inlineData || imagePart?.inline_data;
    if (!imageData?.data || typeof imageData.mimeType !== 'string' && typeof imageData.mime_type !== 'string') {
      await refundCredit(reservation); reservation = null;
      return NextResponse.json({ error: 'The image model returned no usable image. Your credit was refunded.' }, { status: 502 });
    }
    const mime = imageData.mimeType || imageData.mime_type;
    if (!['image/png','image/jpeg','image/webp'].includes(mime)) {
      await refundCredit(reservation); reservation = null;
      return NextResponse.json({ error: 'The image model returned an unsupported image format.' }, { status: 502 });
    }
    const user = await getCurrentUser();
    if (user) await saveGenerationForCurrentUser('image', prompt, '[Generated image saved in this session]');
    const image = `data:${mime};base64,${imageData.data}`;
    return NextResponse.json({ image, mimeType: mime, credits: reservation ? { remaining: reservation.creditsRemaining, plan: reservation.plan } : null, requestId: randomUUID() });
  } catch (error) {
    await refundCredit(reservation);
    console.error('Image generation route error:', error);
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return NextResponse.json({ error: timedOut ? 'Image generation took too long. Please try again.' : 'Image generation failed. Please try again.' }, { status: timedOut ? 504 : 500 });
  }
}
