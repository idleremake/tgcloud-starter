import { api } from 'sdk';
import { helpBlocks, startBlocks } from '../lib/screens.js';
import { editEphemeralInPlace, editMessageInPlace } from '../lib/telegram.js';

export default async function (query) {
  const data = query.data;
  const message = query.message;
  await api.answerCallbackQuery({ callback_query_id: query.id });

  if (!message || (data !== 'help' && data !== 'back')) return;

  const chatId = message.chat.id;
  const blocks = data === 'help' ? helpBlocks() : startBlocks();

  if (message.ephemeral_message_id != null && query.from?.id) {
    await editEphemeralInPlace(chatId, query.from.id, message.ephemeral_message_id, blocks);
    return;
  }

  await editMessageInPlace(chatId, message.message_id, blocks);
}
