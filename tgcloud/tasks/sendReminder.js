import { markOnce } from '../lib/locks.js';
import { sendHtml } from '../lib/telegram.js';

export default async function (input) {
  const chatId = input?.chatId;
  const text = input?.text;
  if (chatId == null || !text) return;

  const onceKey = `sent:${input.onceKey ?? `${chatId}:${text}`}`;
  const first = await markOnce(onceKey, 86400);
  if (!first) return;

  await sendHtml(chatId, `Reminder: ${text}`);
}
