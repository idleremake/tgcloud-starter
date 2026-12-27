# tgcloud-starter

Zero-bloat starter kit and helper library for **Telegram Serverless (`tgcloud`) + Bot API 10.5**.

Clone it and deploy with `npx tgcloud push`, or copy individual modules from `tgcloud/lib/` into an existing bot.

## Why this exists

Telegram Serverless gives you handlers, `sdk` (`api`, `kv`, `tasks`), and a one-command deploy. Bot API 10.5 adds rich messages, ephemeral messages, and in-place edits. A few behaviours still bite in production:

- **Rich sends fail closed.** `sendRichMessage` throws `BotApiError`; this kit falls back to HTML and keeps the keyboard.
- **Ephemeral delivery is not guaranteed.** Group `/status` replies try rich ephemeral (`ephemeral_message_parameters.receiver_user_id`), then HTML ephemeral, then a private DM.
- **Group `rich_message` edits drop custom emoji.** Telegram accepts the edit and silently swaps `<tg-emoji>` for the Unicode fallback. Group edits that contain custom emoji therefore use `parse_mode: 'HTML'` + `<tg-emoji emoji-id="...">`. Private DMs keep `rich_message`.
- **Custom reactions are often rejected** unless the emoji is already on the message or allowed by admins. `reactWithFallback` retries with a standard Unicode reaction.
- **Webhook and task runs overlap.** `withLock` and `markOnce` use `sdk` kv so a double delivery cannot send twice.
- **There is no `setTimeout`.** Delayed work goes through `tasks.enqueue`.

## Quick start

```bash
npm install
npm test
npx tgcloud login
npx tgcloud push
```

Requires Node.js 18+ and a bot with Serverless enabled in @BotFather. `npx tgcloud login` asks for the Serverless CLI access token (`app<id>:<secret>`), which is stored in git-ignored `.tgcloud/`.

Then open the bot and send `/start`.

## API snippets

```js
import { sendRich, sendEphemeralRich, editMessageInPlace } from './lib/telegram.js';
import { heading, paragraph, buttons, callbackButton } from './lib/rich.js';
import { createEmojiPack } from './lib/emoji.js';
import { withLock, markOnce } from './lib/locks.js';
import { mention } from './lib/util.js';

const pack = createEmojiPack({
  spark: { id: '5368324170671202286', fallback: '✨' },
});

await sendRich(chatId, [
  heading([pack.richEmoji('spark'), ' Hello'], 2),
  paragraph(['Hi ', mention(user)]),
  buttons([callbackButton('Help', 'help')]),
]);

// Group: visible only to this user; DM fallback if ephemeral fails
await sendEphemeralRich(chatId, userId, [paragraph('Only you see this.')]);

// Group + custom emoji → HTML <tg-emoji>; DM → rich_message
await editMessageInPlace(chatId, messageId, helpBlocks);

if (await markOnce(`remind:${chatId}`, 60)) {
  await tasks.enqueue('sendReminder', { chatId, text: 'Stretch' }, { delay: 60 });
}

await withLock(`chat:${chatId}`, 15, async () => {
  // only one run at a time
});
```

Helpers live in `tgcloud/lib/`:

| Module | Exports |
| --- | --- |
| `telegram.js` | `safeApi`, `sendHtml`, `sendRich`, `sendDm`, `sendDmRich`, `sendEphemeral`, `sendEphemeralRich`, `editMessageInPlace`, `editEphemeralInPlace`, `pinMessage`, `unpinMessage`, `reactWithFallback` |
| `rich.js` | `rich`, `heading`, `paragraph`, `table`, `cell`, `spoiler`, `expandableQuote`, `buttons`, `urlButton`, `callbackButton`, `inlineKeyboard`, `inlineButton`, `footer`, `divider` |
| `emoji.js` | `createEmojiPack` → `richEmoji`, `htmlEmoji`, `iconId` |
| `locks.js` | `withLock`, `markOnce`, `clearOnce` |
| `util.js` | `escapeHtml`, `mention`, `displayName`, `chunkRows`, `randomId` |

Replace the placeholder custom-emoji ids in `tgcloud/lib/screens.js` with ids from a pack your bot owner can use.

## Local testing

`npm test` runs Node's built-in test runner. `tests/register.mjs` maps the runtime `sdk` import to `tests/mock-sdk.js`, which records Bot API calls and can inject faults:

- rich send failure
- ephemeral failure
- edit failure
- custom reaction rejection

The suite covers every helper, the `rich ephemeral → HTML ephemeral → DM` chain, the group `<tg-emoji>` edit workaround versus DM rich edits, locks, and the starter commands.

On a linked project you can also invoke a handler without deploying:

```bash
npx tgcloud run handlers/message '{ chat: { id: 1, type: "private" }, from: { id: 1, first_name: "Ada" }, text: "/start" }'
```

## Project layout

```
tgcloud-starter/
├─ tgcloud/
│  ├─ handlers/
│  │  ├─ message.js            /start, /me, /status, /remind
│  │  └─ callback_query.js     Help / Back in-place toggle
│  ├─ tasks/
│  │  └─ sendReminder.js       delayed reminder, markOnce on send
│  ├─ lib/                     copy-paste helpers
│  └─ schema.js                kv-only starter; add tables when needed
├─ tests/                      mock sdk + node:test suite
├─ tgcloud.jsonc
├─ package.json
└─ LICENSE
```

`/start` uses a single button inside the rich message. Help / Back edit that same message. `/me` in groups is ephemeral. `/remind <seconds> <text>` enqueues `tasks/sendReminder.js`.

## License

MIT © 2026 Ishant / `idleremake`
