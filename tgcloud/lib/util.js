/**
 * Small string and layout helpers used across the kit.
 */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

/**
 * Escape text for Telegram HTML parse mode.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, (ch) => HTML_ESCAPES[ch]);
}

/**
 * Human-readable name for a Telegram User object.
 * @param {{ first_name?: string, last_name?: string, username?: string, id?: number } | null | undefined} user
 * @returns {string}
 */
export function displayName(user) {
  if (!user) return 'Unknown';
  const parts = [user.first_name, user.last_name].filter(Boolean);
  if (parts.length) return parts.join(' ');
  if (user.username) return user.username;
  if (user.id != null) return String(user.id);
  return 'Unknown';
}

/**
 * HTML mention that works even when the user has no username.
 * @param {{ id: number, first_name?: string, last_name?: string, username?: string }} user
 * @returns {string}
 */
export function mention(user) {
  const name = escapeHtml(displayName(user));
  return `<a href="tg://user?id=${user.id}">${name}</a>`;
}

/**
 * Split a flat list into rows of at most `size` items.
 * Useful for inline keyboards.
 * @template T
 * @param {T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
export function chunkRows(items, size) {
  const width = Math.max(1, Number(size) || 1);
  const rows = [];
  for (let i = 0; i < items.length; i += width) {
    rows.push(items.slice(i, i + width));
  }
  return rows;
}

/**
 * Short unique id for lock tokens, idempotency keys, and callback payloads.
 * @param {string} [prefix]
 * @returns {string}
 */
export function randomId(prefix = '') {
  const body = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}${body}` : body;
}
