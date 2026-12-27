/**
 * Telegram Bot API 10.5 helpers for tgcloud.
 *
 * Every send/edit helper talks to `sdk`'s `api`. Expected Bot API failures
 * (blocked bot, missing rights, rejected rich/ephemeral payloads) fall
 * through a documented chain instead of crashing the handler.
 */

import { api, BotApiError } from 'sdk';
import {
  blocksToHtml,
  extractInlineKeyboard,
  hasCustomEmoji,
  normalizeRich,
  withExtractedMarkup,
} from './rich.js';

const EXPECTED_CODES = new Set([400, 403]);

function isBotApiError(error) {
  return error instanceof BotApiError;
}

function isExpected(error) {
  return isBotApiError(error) && EXPECTED_CODES.has(error.code);
}

function isNotModified(error) {
  return isBotApiError(error) && /not modified/i.test(error.description ?? error.message ?? '');
}

/** Group, supergroup, and channel ids are negative. */
export function isGroupChat(chatId) {
  if (typeof chatId === 'number') return chatId < 0;
  return String(chatId ?? '').startsWith('-');
}

function ephemeralParams(userId, extra = {}) {
  const params = { receiver_user_id: userId };
  if (extra.callback_query_id) params.callback_query_id = extra.callback_query_id;
  if (extra.replace_callback_query_message) params.replace_callback_query_message = true;
  return params;
}

function stripEphemeralHints(extra = {}) {
  const { callback_query_id, replace_callback_query_message, ...rest } = extra;
  return rest;
}

function htmlPayload(chatId, text, extra = {}) {
  return {
    chat_id: chatId,
    text,
    parse_mode: extra.parse_mode ?? 'HTML',
    ...extra,
  };
}

/**
 * Call a Bot API method and swallow expected 400/403 failures.
 * Unexpected errors still throw.
 *
 * @param {string} method
 * @param {object} [params]
 * @returns {Promise<*>} the unwrapped result, or `null` on 400/403
 */
export async function safeApi(method, params = {}) {
  try {
    return await api[method](params);
  } catch (error) {
    if (isExpected(error)) return null;
    throw error;
  }
}

/**
 * Send an HTML message (`parse_mode: 'HTML'`).
 */
export async function sendHtml(chatId, text, extra = {}) {
  return api.sendMessage(htmlPayload(chatId, text, extra));
}

/**
 * Send a rich message. On any `BotApiError`, fall back to HTML with the
 * same inline keyboard (including buttons lifted from in-message rows).
 *
 * @param {number|string} chatId
 * @param {object[]|object|string} blocks  block list, InputRichMessage, or HTML
 * @param {object} [extra]
 */
export async function sendRich(chatId, blocks, extra = {}) {
  const rich_message = normalizeRich(blocks);
  const payloadExtra = withExtractedMarkup(blocks, extra);
  try {
    return await api.sendRichMessage({
      chat_id: chatId,
      rich_message,
      ...payloadExtra,
    });
  } catch (error) {
    if (!isBotApiError(error)) throw error;
    return sendHtml(chatId, blocksToHtml(blocks), payloadExtra);
  }
}

/** Private DM as HTML. `userId` is the chat id of the private chat. */
export async function sendDm(userId, text, extra = {}) {
  return sendHtml(userId, text, extra);
}

/** Private DM as rich, with the same HTML fallback as `sendRich`. */
export async function sendDmRich(userId, blocks, extra = {}) {
  return sendRich(userId, blocks, extra);
}

/**
 * Ephemeral HTML message visible only to `userId`, with automatic DM fallback.
 *
 * @param {number|string} chatId
 * @param {number} userId
 * @param {string} text
 * @param {object} [extra]
 */
export async function sendEphemeral(chatId, userId, text, extra = {}) {
  const rest = stripEphemeralHints(extra);
  try {
    return await api.sendMessage({
      ...htmlPayload(chatId, text, rest),
      ephemeral_message_parameters: ephemeralParams(userId, extra),
    });
  } catch (error) {
    if (!isBotApiError(error)) throw error;
    return sendDm(userId, text, rest);
  }
}

/**
 * Ephemeral rich message with the full fallback chain:
 *   rich ephemeral → HTML ephemeral → private DM (`sendDmRich` / `sendDm`).
 *
 * Inline keyboards and in-message buttons are preserved at every step.
 */
export async function sendEphemeralRich(chatId, userId, blocks, extra = {}) {
  const rich_message = normalizeRich(blocks);
  const rest = withExtractedMarkup(blocks, stripEphemeralHints(extra));
  const eph = ephemeralParams(userId, extra);

  try {
    return await api.sendRichMessage({
      chat_id: chatId,
      rich_message,
      ephemeral_message_parameters: eph,
      ...rest,
    });
  } catch (error) {
    if (!isBotApiError(error)) throw error;
  }

  const html = blocksToHtml(blocks);
  try {
    return await api.sendMessage({
      ...htmlPayload(chatId, html, rest),
      ephemeral_message_parameters: eph,
    });
  } catch (error) {
    if (!isBotApiError(error)) throw error;
  }

  try {
    return await sendDmRich(userId, blocks, rest);
  } catch (error) {
    if (!isBotApiError(error)) throw error;
    return sendDm(userId, html, rest);
  }
}

/** Group edits with custom emoji must use HTML `<tg-emoji>`, not `rich_message`. */
function needsGroupEmojiWorkaround(chatId, content) {
  return isGroupChat(chatId) && hasCustomEmoji(content);
}

function richEditBody(content) {
  if (typeof content === 'string') return { html: content };
  return normalizeRich(content);
}

function htmlEditText(content) {
  if (typeof content === 'string') return content;
  return blocksToHtml(content);
}

function mergeEditMarkup(content, extra) {
  if (extra.reply_markup) return extra;
  const markup = extractInlineKeyboard(content);
  return markup ? { ...extra, reply_markup: markup } : extra;
}

async function editAsHtml(method, ids, content, extra) {
  try {
    return await api[method]({
      ...ids,
      text: htmlEditText(content),
      parse_mode: extra.parse_mode ?? 'HTML',
      ...extra,
    });
  } catch (error) {
    if (isNotModified(error)) return null;
    throw error;
  }
}

async function editAsRichOrHtml(method, ids, content, extra) {
  try {
    return await api[method]({
      ...ids,
      rich_message: richEditBody(content),
      ...extra,
    });
  } catch (error) {
    if (isNotModified(error)) return null;
    if (!isBotApiError(error)) throw error;
    return editAsHtml(method, ids, content, extra);
  }
}

/**
 * Edit a normal message in place.
 *
 * Bot API 10.5 quietly downgrades custom emojis when a *group* message is
 * edited with `rich_message`. Group edits that contain custom emojis
 * therefore go through `parse_mode: 'HTML'` + `<tg-emoji>`. Private DMs
 * keep using `rich_message`.
 */
export async function editMessageInPlace(chatId, messageId, content, extra = {}) {
  const payloadExtra = mergeEditMarkup(content, extra);
  const ids = { chat_id: chatId, message_id: messageId };

  if (needsGroupEmojiWorkaround(chatId, content)) {
    return editAsHtml('editMessageText', ids, content, payloadExtra);
  }
  return editAsRichOrHtml('editMessageText', ids, content, payloadExtra);
}

/**
 * Edit an ephemeral message in place. Same group `<tg-emoji>` workaround
 * as `editMessageInPlace`.
 */
export async function editEphemeralInPlace(chatId, userId, ephemeralMessageId, content, extra = {}) {
  const payloadExtra = mergeEditMarkup(content, extra);
  const ids = {
    chat_id: chatId,
    receiver_user_id: userId,
    ephemeral_message_id: ephemeralMessageId,
  };

  if (needsGroupEmojiWorkaround(chatId, content)) {
    return editAsHtml('editEphemeralMessageText', ids, content, payloadExtra);
  }
  return editAsRichOrHtml('editEphemeralMessageText', ids, content, payloadExtra);
}

/** Pin a message. Missing rights (400/403) resolve to `null`. */
export async function pinMessage(chatId, messageId, extra = {}) {
  return safeApi('pinChatMessage', {
    chat_id: chatId,
    message_id: messageId,
    ...extra,
  });
}

/** Unpin a message. Missing rights (400/403) resolve to `null`. */
export async function unpinMessage(chatId, messageId, extra = {}) {
  const params = { chat_id: chatId, ...extra };
  if (messageId != null) params.message_id = messageId;
  return safeApi('unpinChatMessage', params);
}

/**
 * React with a custom emoji; if Telegram rejects it, fall back to a
 * standard Unicode reaction.
 */
export async function reactWithFallback(chatId, messageId, customEmojiId, fallbackEmoji) {
  try {
    return await api.setMessageReaction({
      chat_id: chatId,
      message_id: messageId,
      reaction: [{ type: 'custom_emoji', custom_emoji_id: String(customEmojiId) }],
    });
  } catch (error) {
    if (!isBotApiError(error)) throw error;
    return api.setMessageReaction({
      chat_id: chatId,
      message_id: messageId,
      reaction: [{ type: 'emoji', emoji: fallbackEmoji }],
    });
  }
}
