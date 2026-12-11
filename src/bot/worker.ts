// Бот думает в отдельном потоке, чтобы экран не замирал.
// Запрос: { id, kind, state }; ответ: { id, result } или { id, error }.

import { runTask, type BotRequest } from './tasks';

const scope = self as unknown as { addEventListener(t: 'message', f: (e: MessageEvent<BotRequest>) => void): void; postMessage(m: unknown): void };
scope.addEventListener('message', (e) => {
  const { id, kind, state } = e.data;
  try { scope.postMessage({ id, result: runTask(kind, state) }); }
  catch (err) { scope.postMessage({ id, error: String(err) }); }
});
