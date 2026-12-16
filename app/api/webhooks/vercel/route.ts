import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

type VercelEvent = {
  id?: string;
  type?: string;
  payload?: {
    target?: string | null;
    deployment?: {
      id?: string;
      url?: string;
      name?: string;
      meta?: Record<string, string | undefined>;
    };
    project?: { id?: string; name?: string };
    links?: { deployment?: string; project?: string };
  };
};

function validSignature(rawBody: string, signature: string, secret: string) {
  const expected = createHmac("sha1", secret).update(rawBody).digest();
  let received: Buffer;
  try {
    received = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function POST(request: NextRequest) {
  const secret = process.env.VERCEL_WEBHOOK_SECRET;
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!secret || !token || !chatId) {
    console.error("Vercel webhook is missing VERCEL_WEBHOOK_SECRET, TELEGRAM_TOKEN, or TELEGRAM_CHAT_ID.");
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-vercel-signature") ?? "";
  if (!validSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let event: VercelEvent;
  try {
    event = JSON.parse(rawBody) as VercelEvent;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  // Vercel sends both events for a ready deployment; accept only one event type.
  if (event.type !== "deployment.succeeded" && event.type !== "deployment.ready") {
    return NextResponse.json({ received: true, ignored: true });
  }

  const payload = event.payload;
  const expectedProjectId = process.env.VERCEL_PROJECT_ID;
  if (payload?.target !== "production" ||
      (expectedProjectId && payload.project?.id !== expectedProjectId)) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const deployment = payload.deployment;
  const deploymentUrl = deployment?.url
    ? (deployment.url.startsWith("http") ? deployment.url : `https://${deployment.url}`)
    : payload.links?.deployment;
  const projectName = deployment?.name || payload.project?.name || "AI_HUB";
  const commit = deployment?.meta?.githubCommitSha?.slice(0, 7);
  const lines = [
    "🚀 *AI_HUB deployed successfully*",
    "",
    `📦 Project: ${projectName}`,
    "🌍 Environment: Production",
    ...(commit ? [`🔖 Commit: ${commit}`] : []),
    ...(deploymentUrl ? [`🔗 ${deploymentUrl}`] : []),
    "",
    "✅ Your website is live.",
  ];

  const telegramResponse = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join("\n"),
      parse_mode: "Markdown",
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  const telegramResult = await telegramResponse.json().catch(() => null);
  if (!telegramResponse.ok || telegramResult?.ok !== true) {
    console.error("Telegram notification failed:", telegramResult);
    return NextResponse.json({ error: "Telegram notification failed." }, { status: 502 });
  }

  return NextResponse.json({ received: true, notified: true });
}
