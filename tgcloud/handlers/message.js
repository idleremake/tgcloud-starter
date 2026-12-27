import { tasks } from 'sdk';
import { markOnce } from '../lib/locks.js';
import { sendEphemeralRich, sendHtml, sendRich } from '../lib/telegram.js';
import { startBlocks, statusBlocks } from '../lib/screens.js';

function parseCommand(text) {
  if (!text || !text.startsWith('/')) return null;
  const [raw, ...args] = text.trim().split(/\s+/);
  const cmd = raw.slice(1).split('@')[0].toLowerCase();
  return { cmd, args, rest: args.join(' ') };
}

function isGroup(chat) {
  return chat?.type === 'group' || chat?.type === 'supergroup' || (chat?.id ?? 0) < 0;
}

export default async function (message) {
  const parsed = parseCommand(message.text);
  if (!parsed) return;

  const chatId = message.chat.id;
  const user = message.from;
  const userId = user?.id;

  if (parsed.cmd === 'start') {
    await sendRich(chatId, startBlocks());
    return;
  }

  if (parsed.cmd === 'me' || parsed.cmd === 'status') {
    const blocks = statusBlocks(user, message.chat);
    if (isGroup(message.chat) && userId) {
      await sendEphemeralRich(chatId, userId, blocks);
    } else {
      await sendRich(chatId, blocks);
    }
    return;
  }

  if (parsed.cmd === 'remind') {
    const seconds = Number.parseInt(parsed.args[0], 10);
    const text = parsed.args.slice(1).join(' ').trim();
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 86400 || !text) {
      await sendHtml(chatId, 'Usage: <code>/remind &lt;seconds&gt; &lt;text&gt;</code>');
      return;
    }

    const onceKey = `remind:${chatId}:${userId}:${seconds}:${text}`;
    const first = await markOnce(onceKey, seconds + 60);
    if (!first) {
      await sendHtml(chatId, 'That reminder is already scheduled.');
      return;
    }

    await tasks.enqueue(
      'sendReminder',
      { chatId, userId, text, onceKey },
      { delay: seconds },
    );
    await sendHtml(chatId, `OK — I will remind you in ${seconds}s.`);
  }
}
