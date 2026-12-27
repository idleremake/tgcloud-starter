/**
 * Concurrency and idempotency primitives backed by `sdk` KV storage.
 *
 * Keys must be 1–128 characters from `A–Z a–z 0–9 _ - . : /`.
 * `withLock` / `markOnce` prefix keys so they stay in that alphabet
 * as long as the caller key does.
 */

import { kv } from 'sdk';
import { randomId } from './util.js';

const KEY_SAFE = /[^A-Za-z0-9_\-.:/]/g;

function storeKey(prefix, key) {
  const raw = `${prefix}:${String(key)}`.replace(KEY_SAFE, '_');
  if (raw.length <= 128) return raw;
  return raw.slice(0, 128);
}

/**
 * Run `fn` only if this process acquired `key`. Concurrent webhook or
 * task runs that lose the race get `undefined` and skip the work.
 *
 * @template T
 * @param {string} key
 * @param {number} ttlSeconds
 * @param {() => (T | Promise<T>)} fn
 * @returns {Promise<T | undefined>}
 */
export async function withLock(key, ttlSeconds, fn) {
  const lockKey = storeKey('lock', key);
  const token = randomId('t');
  const ttl = Math.max(1, Number(ttlSeconds) || 1);
  const acquired = await kv.add(lockKey, token, { ttl });
  if (!acquired) return undefined;

  try {
    return await fn();
  } finally {
    const current = await kv.get(lockKey, { consistent: true });
    if (current === token) await kv.delete(lockKey);
  }
}

/**
 * Record `key` once. Returns `true` the first time, `false` if it is
 * already marked (duplicate webhook, double tap, retried task).
 *
 * @param {string} key
 * @param {number} ttlSeconds
 * @returns {Promise<boolean>}
 */
export async function markOnce(key, ttlSeconds) {
  const onceKey = storeKey('once', key);
  const ttl = Math.max(1, Number(ttlSeconds) || 1);
  return kv.add(onceKey, 1, { ttl });
}

/**
 * Drop a `markOnce` flag so the same key can run again.
 * @param {string} key
 * @returns {Promise<boolean>}
 */
export async function clearOnce(key) {
  return kv.delete(storeKey('once', key));
}
