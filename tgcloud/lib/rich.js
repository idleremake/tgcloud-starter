/**
 * Composable builders for Telegram Serverless rich messages (Bot API 10.5).
 *
 * Builders return InputRichBlock / RichText / button objects that you pass
 * straight to `sendRich`, `sendEphemeralRich`, or `editMessageInPlace`.
 */

import { escapeHtml } from './util.js';

/**
 * Wrap a list of blocks as an InputRichMessage.
 * @param {object[]} blocks
 * @param {{ is_rtl?: boolean, skip_entity_detection?: boolean }} [extra]
 */
export function rich(blocks, extra = {}) {
  return { blocks: Array.isArray(blocks) ? blocks : [blocks], ...extra };
}

/**
 * @param {import('./rich.js').RichTextLike} text
 * @param {number} [size] 1 (largest) – 6 (smallest)
 */
export function heading(text, size = 2) {
  return { type: 'heading', text, size };
}

/** @param {import('./rich.js').RichTextLike} text */
export function paragraph(text) {
  return { type: 'paragraph', text };
}

/**
 * @param {object[][]} rows  Array of rows; each cell is a `cell()` object or raw RichText
 * @param {{ is_bordered?: true, is_striped?: true, is_compact?: true, caption?: unknown }} [opts]
 */
export function table(rows, opts = {}) {
  const cells = rows.map((row) =>
    row.map((item) => (item && typeof item === 'object' && 'text' in item && !item.type ? item : cell(item))),
  );
  return { type: 'table', cells, ...opts };
}

/**
 * @param {unknown} text
 * @param {{ is_header?: true, colspan?: number, rowspan?: number, align?: string, valign?: string }} [opts]
 */
export function cell(text, opts = {}) {
  return { text, ...opts };
}

/** Spoiler RichText node. Nest inside paragraph/heading/cell text. */
export function spoiler(text) {
  return { type: 'spoiler', text };
}

/**
 * Expandable block quotation.
 * @param {object[] | string} blocks  Nested blocks, or a string turned into one paragraph
 * @param {unknown} [credit]
 */
export function expandableQuote(blocks, credit) {
  const inner = Array.isArray(blocks)
    ? blocks
    : [paragraph(blocks)];
  const quote = { type: 'expandable_blockquote', blocks: inner };
  if (credit != null) quote.credit = credit;
  return quote;
}

/**
 * In-message button row (RichBlockButtons). Prefer this for the
 * "single button inside the message" layout.
 * @param {object[]} buttonList
 * @param {'left' | 'center' | 'right'} [align]
 */
export function buttons(buttonList, align) {
  const block = { type: 'buttons', buttons: buttonList };
  if (align) block.align = align;
  return block;
}

export function urlButton(text, url, extra = {}) {
  return { text, url, ...extra };
}

export function callbackButton(text, data, extra = {}) {
  return { text, callback_data: data, ...extra };
}

/** Classic InlineKeyboardMarkup. */
export function inlineKeyboard(rows) {
  return { inline_keyboard: rows };
}

/**
 * Classic InlineKeyboardButton.
 * `action` may be a callback string, a URL, or a partial button object.
 */
export function inlineButton(text, action, extra = {}) {
  if (action && typeof action === 'object') {
    return { text, ...action, ...extra };
  }
  const value = String(action ?? '');
  if (/^(https?:\/\/|tg:\/\/)/i.test(value)) {
    return { text, url: value, ...extra };
  }
  return { text, callback_data: value, ...extra };
}

export function footer(text) {
  return { type: 'footer', text };
}

export function divider() {
  return { type: 'divider' };
}

/** Normalize blocks / InputRichMessage into `{ blocks }` or `{ html }`. */
export function normalizeRich(content) {
  if (content == null) return { blocks: [] };
  if (typeof content === 'string') return { html: content };
  if (Array.isArray(content)) return { blocks: content };
  if (content.blocks || content.html || content.markdown) return content;
  if (content.type) return { blocks: [content] };
  return { blocks: [] };
}

/** True when the payload contains a custom emoji (block node or `<tg-emoji>`). */
export function hasCustomEmoji(content) {
  return walkHasCustomEmoji(content);
}

function walkHasCustomEmoji(node) {
  if (node == null) return false;
  if (typeof node === 'string') return /<tg-emoji[\s>]/i.test(node);
  if (Array.isArray(node)) return node.some(walkHasCustomEmoji);
  if (typeof node !== 'object') return false;
  if (node.type === 'custom_emoji' || node.custom_emoji_id) return true;
  if (typeof node.html === 'string' && /<tg-emoji[\s>]/i.test(node.html)) return true;
  return Object.values(node).some(walkHasCustomEmoji);
}

/** Convert RichText (string | array | typed node) to Telegram HTML. */
export function richTextToHtml(text) {
  if (text == null) return '';
  if (typeof text === 'string' || typeof text === 'number') return escapeHtml(text);
  if (Array.isArray(text)) return text.map(richTextToHtml).join('');
  if (typeof text !== 'object') return escapeHtml(text);

  switch (text.type) {
    case 'custom_emoji':
      return `<tg-emoji emoji-id="${escapeHtml(text.custom_emoji_id)}">${escapeHtml(text.alternative_text ?? '')}</tg-emoji>`;
    case 'bold':
      return `<b>${richTextToHtml(text.text)}</b>`;
    case 'italic':
      return `<i>${richTextToHtml(text.text)}</i>`;
    case 'underline':
      return `<u>${richTextToHtml(text.text)}</u>`;
    case 'strikethrough':
      return `<s>${richTextToHtml(text.text)}</s>`;
    case 'spoiler':
      return `<tg-spoiler>${richTextToHtml(text.text)}</tg-spoiler>`;
    case 'code':
      return `<code>${richTextToHtml(text.text)}</code>`;
    case 'url':
      return `<a href="${escapeHtml(text.url ?? '')}">${richTextToHtml(text.text)}</a>`;
    case 'text_mention':
      return `<a href="tg://user?id=${text.user?.id ?? ''}">${richTextToHtml(text.text)}</a>`;
    default:
      if (text.text != null) return richTextToHtml(text.text);
      return '';
  }
}

/**
 * Flatten rich blocks to HTML suitable for `parse_mode: 'HTML'`.
 * In-message button rows are omitted here; lift them with `extractInlineKeyboard`.
 */
export function blocksToHtml(content) {
  const richMessage = normalizeRich(content);
  if (richMessage.html) return richMessage.html;
  const blocks = richMessage.blocks ?? [];
  return blocks.map(blockToHtml).filter(Boolean).join('\n');
}

function blockToHtml(block) {
  if (!block || typeof block !== 'object') return richTextToHtml(block);
  switch (block.type) {
    case 'heading':
      return `<b>${richTextToHtml(block.text)}</b>`;
    case 'paragraph':
      return richTextToHtml(block.text);
    case 'footer':
      return `<i>${richTextToHtml(block.text)}</i>`;
    case 'divider':
      return '────────';
    case 'pre':
      return `<pre>${richTextToHtml(block.text)}</pre>`;
    case 'blockquote':
    case 'expandable_blockquote': {
      const inner = (block.blocks ?? []).map(blockToHtml).filter(Boolean).join('\n');
      const credit = block.credit != null ? `\n${richTextToHtml(block.credit)}` : '';
      const expandable = block.type === 'expandable_blockquote' ? ' expandable' : '';
      return `<blockquote${expandable}>${inner}${credit}</blockquote>`;
    }
    case 'table':
      return tableToHtml(block);
    case 'buttons':
      return '';
    default:
      if (block.text != null) return richTextToHtml(block.text);
      if (Array.isArray(block.blocks)) return block.blocks.map(blockToHtml).filter(Boolean).join('\n');
      return '';
  }
}

function tableToHtml(block) {
  const rows = block.cells ?? [];
  return rows
    .map((row) =>
      row
        .map((c) => richTextToHtml(c?.text ?? ''))
        .join(' · '),
    )
    .join('\n');
}

/**
 * Turn in-message RichBlockButtons rows into a classic inline keyboard
 * so HTML fallbacks keep the same actions.
 */
export function extractInlineKeyboard(content) {
  const richMessage = normalizeRich(content);
  const blocks = richMessage.blocks ?? [];
  const rows = [];
  for (const block of blocks) {
    if (block?.type !== 'buttons' || !Array.isArray(block.buttons)) continue;
    rows.push(block.buttons.map(richButtonToInline));
  }
  return rows.length ? { inline_keyboard: rows } : null;
}

function richButtonToInline(button) {
  const text = richTextToPlain(button?.text);
  const inline = { text: text || '•' };
  if (button?.url) inline.url = button.url;
  else if (button?.callback_data) inline.callback_data = button.callback_data;
  else if (button?.web_app) inline.web_app = button.web_app;
  if (button?.style && button.style !== 'link') inline.style = button.style;
  return inline;
}

function richTextToPlain(text) {
  if (text == null) return '';
  if (typeof text === 'string' || typeof text === 'number') return String(text);
  if (Array.isArray(text)) return text.map(richTextToPlain).join('');
  if (typeof text !== 'object') return String(text);
  if (text.type === 'custom_emoji') return text.alternative_text ?? '';
  if (text.text != null) return richTextToPlain(text.text);
  return '';
}

/**
 * Merge caller reply_markup with buttons extracted from rich blocks.
 * Caller markup wins when both are present.
 */
export function withExtractedMarkup(content, extra = {}) {
  if (extra.reply_markup) return extra;
  const markup = extractInlineKeyboard(content);
  return markup ? { ...extra, reply_markup: markup } : extra;
}
