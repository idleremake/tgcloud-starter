/**
 * Custom-emoji pack helpers.
 *
 * `entries` maps a short name to either:
 *   { id: '5368…', fallback: '✨' }
 *   ['5368…', '✨']
 *
 * Replace the ids with stickers from a pack your bot owner can use.
 */

function normalizeEntry(entry) {
  if (Array.isArray(entry)) {
    return { id: String(entry[0]), fallback: String(entry[1] ?? '•') };
  }
  if (entry && typeof entry === 'object') {
    return {
      id: String(entry.id ?? entry.custom_emoji_id ?? ''),
      fallback: String(entry.fallback ?? entry.alternative_text ?? '•'),
    };
  }
  throw new Error('Emoji pack entries must be { id, fallback } or [id, fallback]');
}

/**
 * @param {Record<string, { id: string, fallback: string } | [string, string]>} entries
 */
export function createEmojiPack(entries) {
  const table = {};
  for (const [name, entry] of Object.entries(entries ?? {})) {
    table[name] = normalizeEntry(entry);
  }

  function lookup(name) {
    const found = table[name];
    if (!found) throw new Error(`Unknown emoji "${name}"`);
    return found;
  }

  return {
    /** RichTextCustomEmoji node for rich-message blocks. */
    richEmoji(name) {
      const { id, fallback } = lookup(name);
      return {
        type: 'custom_emoji',
        custom_emoji_id: id,
        alternative_text: fallback,
      };
    },

    /** HTML `<tg-emoji>` tag for parse_mode: 'HTML' messages and group edits. */
    htmlEmoji(name) {
      const { id, fallback } = lookup(name);
      return `<tg-emoji emoji-id="${id}">${fallback}</tg-emoji>`;
    },

    /** Custom emoji id for button icons (`icon_custom_emoji_id`) and reactions. */
    iconId(name) {
      return lookup(name).id;
    },

    /** Unicode fallback for a named emoji. */
    fallback(name) {
      return lookup(name).fallback;
    },
  };
}
