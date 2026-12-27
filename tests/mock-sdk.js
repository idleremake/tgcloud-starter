/**
 * In-memory stand-in for the tgcloud `sdk` module.
 * Tests toggle `faults` to force the helper fallback chains.
 */

export class BotApiError extends Error {
  /**
   * @param {number} code
   * @param {string} description
   * @param {string} [method]
   * @param {object} [parameters]
   */
  constructor(code, description, method, parameters) {
    super(description);
    this.name = 'BotApiError';
    this.code = code;
    this.description = description;
    this.method = method;
    this.parameters = parameters;
  }
}

export class TaskError extends Error {
  constructor(type, description, parameters) {
    super(description);
    this.name = 'TaskError';
    this.type = type;
    this.description = description;
    this.parameters = parameters;
  }
}

export const faults = {
  rich: false,
  richEphemeral: false,
  ephemeral: false,
  html: false,
  dmRich: false,
  edit: false,
  customReaction: false,
  pin: false,
  unexpected: false,
};

export const calls = [];
export const taskQueue = [];

let nextMessageId = 1;
let nextEphemeralId = 1;

const store = new Map();

function alive(entry) {
  if (!entry) return false;
  if (entry.expiresAt != null && entry.expiresAt <= Date.now()) {
    return false;
  }
  return true;
}

function read(key) {
  const entry = store.get(key);
  if (!alive(entry)) {
    if (entry) store.delete(key);
    return null;
  }
  return entry.value;
}

function write(key, value, ttl) {
  store.set(key, {
    value,
    expiresAt: ttl != null ? Date.now() + Number(ttl) * 1000 : null,
  });
}

export const kv = {
  async get(key) {
    return read(key);
  },
  async set(key, value, opts = {}) {
    write(key, value, opts.ttl);
  },
  async add(key, value, opts = {}) {
    if (read(key) !== null) return false;
    write(key, value, opts.ttl);
    return true;
  },
  async delete(key) {
    const existed = read(key) !== null;
    store.delete(key);
    return existed;
  },
  async compareAndSwap(key, expected, value, opts = {}) {
    const current = read(key);
    if (current !== expected) return { ok: false, value: current };
    write(key, value, opts.ttl);
    return { ok: true, value };
  },
};

export const cache = kv;

export const tasks = {
  async enqueue(name, input = {}, opts = {}) {
    taskQueue.push({ name, input, opts });
  },
};

function fail(method, description, code = 400) {
  throw new BotApiError(code, description, method);
}

function messageResult(params) {
  const chatId = params.chat_id;
  const result = {
    message_id: nextMessageId++,
    chat: { id: chatId, type: Number(chatId) < 0 ? 'supergroup' : 'private' },
    text: params.text,
    rich_message: params.rich_message,
    reply_markup: params.reply_markup,
  };
  if (params.ephemeral_message_parameters) {
    result.ephemeral_message_id = nextEphemeralId++;
    result.receiver_user_id = params.ephemeral_message_parameters.receiver_user_id;
  }
  return result;
}

async function invoke(method, params = {}) {
  calls.push({ method, params: structuredClone(params) });

  if (faults.unexpected) {
    fail(method, 'Internal Server Error', 500);
  }

  if (faults.edit && (method === 'editMessageText' || method === 'editEphemeralMessageText')) {
    fail(method, 'Bad Request: message cannot be edited');
  }

  if (method === 'setMessageReaction') {
    const kind = params.reaction?.[0]?.type;
    if (kind === 'custom_emoji' && faults.customReaction) {
      fail(method, 'Bad Request: REACTION_INVALID');
    }
    return true;
  }

  if ((method === 'pinChatMessage' || method === 'unpinChatMessage') && faults.pin) {
    fail(method, 'Bad Request: not enough rights to pin/unpin', 403);
  }

  const isEphemeral = Boolean(params.ephemeral_message_parameters);

  if (method === 'sendRichMessage') {
    if (faults.rich) fail(method, 'Bad Request: rich messages are not available');
    if (faults.richEphemeral && isEphemeral) {
      fail(method, 'Bad Request: rich ephemeral rejected');
    }
    if (faults.dmRich && !isEphemeral && Number(params.chat_id) > 0) {
      fail(method, 'Bad Request: rich DM rejected');
    }
  }

  if (isEphemeral && faults.ephemeral && method !== 'sendRichMessage') {
    fail(method, 'Bad Request: ephemeral rejected');
  }
  if (isEphemeral && faults.ephemeral && method === 'sendRichMessage' && !faults.rich && !faults.richEphemeral) {
    fail(method, 'Bad Request: ephemeral rejected');
  }

  if (method === 'sendMessage' && faults.html && !isEphemeral) {
    fail(method, 'Bad Request: html send rejected');
  }

  if (method === 'answerCallbackQuery') return true;
  if (method === 'pinChatMessage' || method === 'unpinChatMessage') return true;
  if (method === 'editMessageText' || method === 'editEphemeralMessageText') {
    if (method === 'editEphemeralMessageText') return true;
    return messageResult(params);
  }
  if (method === 'sendMessage' || method === 'sendRichMessage') {
    return messageResult(params);
  }
  if (method === 'getMe') return { id: 1, is_bot: true, first_name: 'Starter', username: 'starter_bot' };

  return true;
}

export const api = new Proxy(
  {},
  {
    get(_target, method) {
      if (method === 'then') return undefined;
      return (params) => invoke(String(method), params ?? {});
    },
  },
);

export function resetMock() {
  calls.length = 0;
  taskQueue.length = 0;
  store.clear();
  nextMessageId = 1;
  nextEphemeralId = 1;
  for (const key of Object.keys(faults)) faults[key] = false;
}

export function callsOf(method) {
  return calls.filter((c) => c.method === method);
}

export function lastCall(method) {
  const list = method ? callsOf(method) : calls;
  return list[list.length - 1] ?? null;
}
