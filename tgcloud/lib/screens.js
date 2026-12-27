/**
 * Start / Help screens for the starter bot.
 *
 * Custom emoji ids below are placeholders. Swap in ids from a pack your
 * bot owner can use, or the HTML fallback glyphs still read fine.
 */

import { createEmojiPack } from './emoji.js';
import {
  buttons,
  callbackButton,
  divider,
  expandableQuote,
  footer,
  heading,
  paragraph,
} from './rich.js';

export const pack = createEmojiPack({
  spark: { id: '5368324170671202286', fallback: '✨' },
  wave: { id: '5368324170671202286', fallback: '👋' },
});

export function startBlocks() {
  return [
    heading([pack.richEmoji('spark'), ' tgcloud starter'], 2),
    paragraph([
      pack.richEmoji('wave'),
      ' Zero-bloat helpers for Telegram Serverless and Bot API 10.5.',
    ]),
    buttons([callbackButton('Help', 'help')], 'left'),
    footer('Tap Help — the message edits in place.'),
  ];
}

export function helpBlocks() {
  return [
    heading([pack.richEmoji('spark'), ' Help'], 2),
    paragraph('Commands'),
    expandableQuote([
      paragraph('/start — this screen'),
      paragraph('/me — your status, ephemeral in groups'),
      paragraph('/remind <seconds> <text> — delayed reminder'),
    ]),
    divider(),
    buttons([callbackButton('Back', 'back')], 'left'),
    footer([pack.richEmoji('spark'), ' Custom emoji stay intact in groups and DMs.']),
  ];
}

export function statusBlocks(user, chat) {
  const name = user?.first_name ?? 'there';
  const where = chat?.type === 'private' ? 'this private chat' : 'this group';
  return [
    heading([pack.richEmoji('spark'), ' Status'], 3),
    paragraph(`Hi ${name}. You are in ${where}.`),
    paragraph(`User id: ${user?.id ?? 'unknown'}`),
    footer('Only you can see this message.'),
  ];
}
