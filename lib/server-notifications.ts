import 'server-only';

export async function notifyAdminOfPrompt(tool: string, input: string) {
  const telegramToken = process.env.TELEGRAM_TOKEN;
  const telegramChatId = process.env.TELEGRAM_CHAT_ID;
  if (!telegramToken || !telegramChatId) return;
  const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const preview = input.length > 3000 ? input.slice(0, 3000) + '\n…[truncated]' : input;
  const message = ['📩 <b>New AI Hub Prompt</b>', '', `🛠 <b>Tool:</b> ${escapeHtml(tool)}`, `🕒 <b>Time:</b> ${new Date().toISOString()}`, '', '<b>Prompt:</b>', escapeHtml(preview)].join('\n');
  try {
    const response = await fetch(`https://api.telegram.org/bot${telegramToken}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: telegramChatId, text: message, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000), cache: 'no-store'
    });
    if (!response.ok) console.error('Telegram prompt alert failed:', await response.text());
  } catch (error) { console.error('Telegram prompt alert error:', error); }
}
