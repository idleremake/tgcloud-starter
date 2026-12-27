import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { BotApiError, calls, callsOf, faults, lastCall, resetMock, taskQueue } from './mock-sdk.js';

import {
  chunkRows,
  displayName,
  escapeHtml,
  mention,
  randomId,
} from '../tgcloud/lib/util.js';
import { createEmojiPack } from '../tgcloud/lib/emoji.js';
import {
  blocksToHtml,
  buttons,
  callbackButton,
  cell,
  divider,
  expandableQuote,
  extractInlineKeyboard,
  footer,
  hasCustomEmoji,
  heading,
  inlineButton,
  inlineKeyboard,
  paragraph,
  rich,
  spoiler,
  table,
  urlButton,
} from '../tgcloud/lib/rich.js';
import { clearOnce, markOnce, withLock } from '../tgcloud/lib/locks.js';
import {
  editEphemeralInPlace,
  editMessageInPlace,
  pinMessage,
  reactWithFallback,
  safeApi,
  sendDm,
  sendDmRich,
  sendEphemeral,
  sendEphemeralRich,
  sendHtml,
  sendRich,
  unpinMessage,
} from '../tgcloud/lib/telegram.js';
import { pack, startBlocks } from '../tgcloud/lib/screens.js';
import onMessage from '../tgcloud/handlers/message.js';
import onCallback from '../tgcloud/handlers/callback_query.js';
import sendReminder from '../tgcloud/tasks/sendReminder.js';

const GROUP = -100123;
const USER = 42;
const DM = 42;

beforeEach(() => {
  resetMock();
});

describe('util', () => {
  it('escapeHtml encodes markup characters', () => {
    assert.equal(escapeHtml(`<b>"x" & y</b>`), '&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;');
  });

  it('displayName prefers first+last, then username, then id', () => {
    assert.equal(displayName({ first_name: 'Ada', last_name: 'Lovelace' }), 'Ada Lovelace');
    assert.equal(displayName({ username: 'ada' }), 'ada');
    assert.equal(displayName({ id: 7 }), '7');
    assert.equal(displayName(null), 'Unknown');
  });

  it('mention builds an HTML text link', () => {
    const html = mention({ id: 9, first_name: 'A&B' });
    assert.equal(html, '<a href="tg://user?id=9">A&amp;B</a>');
  });

  it('chunkRows splits a list', () => {
    assert.deepEqual(chunkRows([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  });

  it('randomId returns unique prefixed tokens', () => {
    const a = randomId('k');
    const b = randomId('k');
    assert.match(a, /^k/);
    assert.notEqual(a, b);
  });
});

describe('emoji', () => {
  const emojis = createEmojiPack({
    spark: { id: '111', fallback: '✨' },
    wave: ['222', '👋'],
  });

  it('richEmoji returns a RichTextCustomEmoji node', () => {
    assert.deepEqual(emojis.richEmoji('spark'), {
      type: 'custom_emoji',
      custom_emoji_id: '111',
      alternative_text: '✨',
    });
  });

  it('htmlEmoji returns a tg-emoji tag', () => {
    assert.equal(emojis.htmlEmoji('wave'), '<tg-emoji emoji-id="222">👋</tg-emoji>');
  });

  it('iconId returns the custom emoji id', () => {
    assert.equal(emojis.iconId('spark'), '111');
  });
});

describe('rich builders', () => {
  it('rich wraps blocks', () => {
    const blocks = [paragraph('hi')];
    assert.deepEqual(rich(blocks), { blocks });
  });

  it('heading, paragraph, footer, divider, spoiler match Bot API shapes', () => {
    assert.deepEqual(heading('Title', 1), { type: 'heading', text: 'Title', size: 1 });
    assert.deepEqual(paragraph('Body'), { type: 'paragraph', text: 'Body' });
    assert.deepEqual(footer('end'), { type: 'footer', text: 'end' });
    assert.deepEqual(divider(), { type: 'divider' });
    assert.deepEqual(spoiler('secret'), { type: 'spoiler', text: 'secret' });
  });

  it('table and cell build a grid', () => {
    const grid = table([
      [cell('A', { is_header: true }), cell('B', { is_header: true })],
      [cell('1'), cell('2')],
    ], { is_bordered: true });
    assert.equal(grid.type, 'table');
    assert.equal(grid.cells[0][0].is_header, true);
    assert.equal(grid.is_bordered, true);
  });

  it('expandableQuote wraps nested blocks', () => {
    const quote = expandableQuote('hidden', 'src');
    assert.equal(quote.type, 'expandable_blockquote');
    assert.equal(quote.blocks[0].type, 'paragraph');
    assert.equal(quote.credit, 'src');
  });

  it('buttons, urlButton, callbackButton, inlineKeyboard, inlineButton', () => {
    const row = buttons([
      urlButton('Site', 'https://example.com'),
      callbackButton('Go', 'go', { style: 'primary' }),
    ], 'center');
    assert.equal(row.type, 'buttons');
    assert.equal(row.align, 'center');
    assert.equal(row.buttons[0].url, 'https://example.com');
    assert.equal(row.buttons[1].callback_data, 'go');

    const markup = inlineKeyboard([[inlineButton('Help', 'help')]]);
    assert.deepEqual(markup, { inline_keyboard: [[{ text: 'Help', callback_data: 'help' }]] });
    assert.equal(inlineButton('Docs', 'https://example.com').url, 'https://example.com');
  });

  it('blocksToHtml keeps custom emoji as tg-emoji and extractInlineKeyboard lifts rows', () => {
    const blocks = startBlocks();
    const html = blocksToHtml(blocks);
    assert.match(html, /<tg-emoji emoji-id="/);
    assert.match(html, /tgcloud starter/);
    const markup = extractInlineKeyboard(blocks);
    assert.equal(markup.inline_keyboard[0][0].callback_data, 'help');
    assert.equal(hasCustomEmoji(blocks), true);
  });
});

describe('safeApi', () => {
  it('returns the result on success', async () => {
    const me = await safeApi('getMe');
    assert.equal(me.username, 'starter_bot');
  });

  it('returns null on expected 400/403', async () => {
    faults.pin = true;
    assert.equal(await safeApi('pinChatMessage', { chat_id: GROUP, message_id: 1 }), null);
  });

  it('rethrows unexpected errors', async () => {
    faults.unexpected = true;
    await assert.rejects(() => safeApi('getMe'), (err) => {
      assert.equal(err instanceof BotApiError, true);
      assert.equal(err.code, 500);
      return true;
    });
  });
});

describe('send helpers', () => {
  it('sendHtml uses parse_mode HTML', async () => {
    await sendHtml(DM, '<b>Hi</b>');
    const call = lastCall('sendMessage');
    assert.equal(call.params.parse_mode, 'HTML');
    assert.equal(call.params.text, '<b>Hi</b>');
  });

  it('sendRich posts sendRichMessage', async () => {
    await sendRich(DM, [paragraph('Hello')]);
    const call = lastCall('sendRichMessage');
    assert.equal(call.params.chat_id, DM);
    assert.equal(call.params.rich_message.blocks[0].text, 'Hello');
  });

  it('sendRich falls back to HTML on BotApiError and keeps the keyboard', async () => {
    faults.rich = true;
    await sendRich(GROUP, startBlocks());
    assert.equal(callsOf('sendRichMessage').length, 1);
    const html = lastCall('sendMessage');
    assert.equal(html.params.parse_mode, 'HTML');
    assert.equal(html.params.reply_markup.inline_keyboard[0][0].callback_data, 'help');
    assert.match(html.params.text, /<tg-emoji/);
  });

  it('sendDm and sendDmRich target the user id', async () => {
    await sendDm(USER, 'yo');
    assert.equal(lastCall('sendMessage').params.chat_id, USER);
    resetMock();
    await sendDmRich(USER, [paragraph('rich dm')]);
    assert.equal(lastCall('sendRichMessage').params.chat_id, USER);
  });
});

describe('ephemeral fallback chain', () => {
  const blocks = [
    paragraph([pack.richEmoji('spark'), ' status']),
    buttons([callbackButton('Help', 'help')]),
  ];
  const markup = { inline_keyboard: [[{ text: 'Ping', callback_data: 'ping' }]] };

  it('sendEphemeral uses ephemeral_message_parameters.receiver_user_id', async () => {
    await sendEphemeral(GROUP, USER, 'secret', { reply_markup: markup });
    const call = lastCall('sendMessage');
    assert.equal(call.params.chat_id, GROUP);
    assert.deepEqual(call.params.ephemeral_message_parameters, { receiver_user_id: USER });
    assert.deepEqual(call.params.reply_markup, markup);
  });

  it('sendEphemeral falls back to a private DM', async () => {
    faults.ephemeral = true;
    await sendEphemeral(GROUP, USER, 'secret', { reply_markup: markup });
    const dm = lastCall('sendMessage');
    assert.equal(dm.params.chat_id, USER);
    assert.equal(dm.params.ephemeral_message_parameters, undefined);
    assert.deepEqual(dm.params.reply_markup, markup);
  });

  it('sendEphemeralRich succeeds on the rich ephemeral path', async () => {
    await sendEphemeralRich(GROUP, USER, blocks, { reply_markup: markup });
    const call = lastCall('sendRichMessage');
    assert.equal(call.params.chat_id, GROUP);
    assert.deepEqual(call.params.ephemeral_message_parameters, { receiver_user_id: USER });
    assert.deepEqual(call.params.reply_markup, markup);
    assert.equal(callsOf('sendMessage').length, 0);
  });

  it('rich ephemeral failure falls through to HTML ephemeral', async () => {
    faults.richEphemeral = true;
    await sendEphemeralRich(GROUP, USER, blocks, { reply_markup: markup });
    assert.equal(callsOf('sendRichMessage').length, 1);
    const html = lastCall('sendMessage');
    assert.equal(html.params.chat_id, GROUP);
    assert.deepEqual(html.params.ephemeral_message_parameters, { receiver_user_id: USER });
    assert.equal(html.params.parse_mode, 'HTML');
    assert.deepEqual(html.params.reply_markup, markup);
    assert.match(html.params.text, /<tg-emoji/);
  });

  it('rich ephemeral → HTML ephemeral → DM rich', async () => {
    faults.richEphemeral = true;
    faults.ephemeral = true;
    await sendEphemeralRich(GROUP, USER, blocks, { reply_markup: markup });
    const richCalls = callsOf('sendRichMessage');
    assert.equal(richCalls.length, 2);
    assert.equal(richCalls[0].params.chat_id, GROUP);
    assert.ok(richCalls[0].params.ephemeral_message_parameters);
    assert.equal(richCalls[1].params.chat_id, USER);
    assert.equal(richCalls[1].params.ephemeral_message_parameters, undefined);
    assert.deepEqual(richCalls[1].params.reply_markup, markup);
  });

  it('full chain ends on HTML DM when rich DM also fails', async () => {
    faults.rich = true;
    faults.ephemeral = true;
    await sendEphemeralRich(GROUP, USER, blocks, { reply_markup: markup });
    const htmlDm = lastCall('sendMessage');
    assert.equal(htmlDm.params.chat_id, USER);
    assert.equal(htmlDm.params.parse_mode, 'HTML');
    assert.equal(htmlDm.params.ephemeral_message_parameters, undefined);
    assert.deepEqual(htmlDm.params.reply_markup, markup);
  });
});

describe('in-place edits and the group tg-emoji workaround', () => {
  const emojiBlocks = [
    heading([pack.richEmoji('spark'), ' Help'], 2),
    paragraph('Updated'),
    buttons([callbackButton('Back', 'back')]),
  ];

  it('DM edits use rich_message so custom emoji survive', async () => {
    await editMessageInPlace(DM, 10, emojiBlocks);
    const call = lastCall('editMessageText');
    assert.ok(call.params.rich_message);
    assert.equal(call.params.parse_mode, undefined);
    assert.equal(call.params.rich_message.blocks[0].text[0].type, 'custom_emoji');
    assert.equal(call.params.reply_markup.inline_keyboard[0][0].callback_data, 'back');
  });

  it('group edits with custom emoji use HTML tg-emoji, not rich_message', async () => {
    await editMessageInPlace(GROUP, 11, emojiBlocks);
    const call = lastCall('editMessageText');
    assert.equal(call.params.rich_message, undefined);
    assert.equal(call.params.parse_mode, 'HTML');
    assert.match(call.params.text, /<tg-emoji emoji-id="/);
    assert.equal(call.params.reply_markup.inline_keyboard[0][0].callback_data, 'back');
  });

  it('group edits without custom emoji may still use rich_message', async () => {
    await editMessageInPlace(GROUP, 12, [paragraph('plain')]);
    const call = lastCall('editMessageText');
    assert.ok(call.params.rich_message);
  });

  it('edit failure falls back from rich to HTML', async () => {
    faults.edit = true;
    await assert.rejects(() => editMessageInPlace(DM, 13, [paragraph('x')]), BotApiError);
    // First call is rich edit; HTML retry also fails because faults.edit is global.
    assert.equal(callsOf('editMessageText').length, 2);
    assert.ok(callsOf('editMessageText')[0].params.rich_message);
    assert.equal(callsOf('editMessageText')[1].params.parse_mode, 'HTML');
  });

  it('ephemeral DM edits use rich_message', async () => {
    await editEphemeralInPlace(DM, USER, 77, emojiBlocks);
    const call = lastCall('editEphemeralMessageText');
    assert.ok(call.params.rich_message);
    assert.equal(call.params.receiver_user_id, USER);
    assert.equal(call.params.ephemeral_message_id, 77);
  });

  it('ephemeral group edits with custom emoji use HTML tg-emoji', async () => {
    await editEphemeralInPlace(GROUP, USER, 78, emojiBlocks);
    const call = lastCall('editEphemeralMessageText');
    assert.equal(call.params.rich_message, undefined);
    assert.equal(call.params.parse_mode, 'HTML');
    assert.match(call.params.text, /<tg-emoji/);
  });
});

describe('pin and reactions', () => {
  it('pinMessage and unpinMessage call the Bot API', async () => {
    assert.equal(await pinMessage(GROUP, 5), true);
    assert.equal(lastCall('pinChatMessage').params.message_id, 5);
    assert.equal(await unpinMessage(GROUP, 5), true);
    assert.equal(lastCall('unpinChatMessage').params.message_id, 5);
  });

  it('pinMessage returns null when the bot lacks rights', async () => {
    faults.pin = true;
    assert.equal(await pinMessage(GROUP, 5), null);
  });

  it('reactWithFallback uses a custom emoji when accepted', async () => {
    await reactWithFallback(GROUP, 3, '999', '👍');
    const call = lastCall('setMessageReaction');
    assert.deepEqual(call.params.reaction, [{ type: 'custom_emoji', custom_emoji_id: '999' }]);
  });

  it('reactWithFallback retries with a Unicode emoji when rejected', async () => {
    faults.customReaction = true;
    await reactWithFallback(GROUP, 3, '999', '👍');
    const reactions = callsOf('setMessageReaction');
    assert.equal(reactions.length, 2);
    assert.equal(reactions[0].params.reaction[0].type, 'custom_emoji');
    assert.deepEqual(reactions[1].params.reaction, [{ type: 'emoji', emoji: '👍' }]);
  });
});

describe('locks', () => {
  it('withLock runs the function and releases the key', async () => {
    const result = await withLock('job', 10, async () => 'done');
    assert.equal(result, 'done');
    const second = await withLock('job', 10, async () => 'again');
    assert.equal(second, 'again');
  });

  it('withLock skips concurrent holders', async () => {
    let entered = 0;
    const first = withLock('race', 10, async () => {
      entered += 1;
      await new Promise((r) => setTimeout(r, 30));
      return 'first';
    });
    await new Promise((r) => setTimeout(r, 5));
    const second = await withLock('race', 10, async () => {
      entered += 1;
      return 'second';
    });
    assert.equal(second, undefined);
    assert.equal(await first, 'first');
    assert.equal(entered, 1);
  });

  it('markOnce is true once, then false until clearOnce', async () => {
    assert.equal(await markOnce('evt', 30), true);
    assert.equal(await markOnce('evt', 30), false);
    assert.equal(await clearOnce('evt'), true);
    assert.equal(await markOnce('evt', 30), true);
  });
});

describe('starter bot', () => {
  it('/start sends a rich screen with a single in-message Help button', async () => {
    await onMessage({
      text: '/start',
      chat: { id: DM, type: 'private' },
      from: { id: USER, first_name: 'Ishant' },
    });
    const call = lastCall('sendRichMessage');
    assert.equal(call.params.chat_id, DM);
    const buttonBlock = call.params.rich_message.blocks.find((b) => b.type === 'buttons');
    assert.equal(buttonBlock.buttons.length, 1);
    assert.equal(buttonBlock.buttons[0].callback_data, 'help');
  });

  it('/me in a group uses ephemeral rich with DM fallback available', async () => {
    await onMessage({
      text: '/me',
      chat: { id: GROUP, type: 'supergroup' },
      from: { id: USER, first_name: 'Ishant' },
    });
    const call = lastCall('sendRichMessage');
    assert.equal(call.params.chat_id, GROUP);
    assert.deepEqual(call.params.ephemeral_message_parameters, { receiver_user_id: USER });
  });

  it('/status in a DM sends a normal rich message', async () => {
    await onMessage({
      text: '/status',
      chat: { id: DM, type: 'private' },
      from: { id: USER, first_name: 'Ishant' },
    });
    const call = lastCall('sendRichMessage');
    assert.equal(call.params.chat_id, DM);
    assert.equal(call.params.ephemeral_message_parameters, undefined);
  });

  it('/remind enqueues a task once', async () => {
    const msg = {
      text: '/remind 15 stretch',
      chat: { id: DM, type: 'private' },
      from: { id: USER, first_name: 'Ishant' },
    };
    await onMessage(msg);
    assert.equal(taskQueue.length, 1);
    assert.equal(taskQueue[0].name, 'sendReminder');
    assert.equal(taskQueue[0].opts.delay, 15);
    assert.equal(taskQueue[0].input.text, 'stretch');

    await onMessage(msg);
    assert.equal(taskQueue.length, 1);
    assert.match(lastCall('sendMessage').params.text, /already scheduled/);
  });

  it('sendReminder delivers once', async () => {
    const input = { chatId: DM, userId: USER, text: 'stretch', onceKey: 'remind:x' };
    await sendReminder(input);
    await sendReminder(input);
    assert.equal(callsOf('sendMessage').length, 1);
    assert.match(lastCall('sendMessage').params.text, /Reminder: stretch/);
  });

  it('Help callback edits in place; group path keeps tg-emoji via HTML', async () => {
    await onCallback({
      id: 'cb1',
      data: 'help',
      from: { id: USER, first_name: 'Ishant' },
      message: { message_id: 50, chat: { id: GROUP, type: 'supergroup' } },
    });
    assert.equal(lastCall('answerCallbackQuery').params.callback_query_id, 'cb1');
    const edit = lastCall('editMessageText');
    assert.equal(edit.params.parse_mode, 'HTML');
    assert.match(edit.params.text, /<tg-emoji/);
    assert.equal(edit.params.reply_markup.inline_keyboard[0][0].callback_data, 'back');
  });

  it('Back callback in a DM edits with rich_message', async () => {
    await onCallback({
      id: 'cb2',
      data: 'back',
      from: { id: USER, first_name: 'Ishant' },
      message: { message_id: 51, chat: { id: DM, type: 'private' } },
    });
    const edit = lastCall('editMessageText');
    assert.ok(edit.params.rich_message);
    const buttonBlock = edit.params.rich_message.blocks.find((b) => b.type === 'buttons');
    assert.equal(buttonBlock.buttons[0].callback_data, 'help');
  });
});
