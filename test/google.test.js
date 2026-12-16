import { test } from 'node:test';
import assert from 'node:assert/strict';

const { api, GOOGLE_TIMEOUT_MS } = await import('../lib/google.js');

test('las llamadas a Google llevan un límite de tiempo', async () => {
  let init;
  const fetchImpl = async (url, i) => { init = i; return new Response('{"items":[]}'); };
  assert.deepEqual(await api('tok', 'https://www.googleapis.com/x', { fetchImpl }), { items: [] });
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.headers.authorization, 'Bearer tok');
  assert.ok(GOOGLE_TIMEOUT_MS > 0 && GOOGLE_TIMEOUT_MS <= 30000);
});

test('si Google no responde a tiempo, la llamada falla en vez de colgarse', async () => {
  // fetch falso que nunca responde hasta que lo cortan (el setTimeout mantiene vivo el proceso: en Node 22 el del timeout no)
  const fetchImpl = (url, { signal }) => new Promise((_, reject) => {
    const keepAlive = setTimeout(() => {}, 5000);
    signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(signal.reason); });
  });
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = () => realTimeout.call(AbortSignal, 10);
  try {
    await assert.rejects(api('tok', 'https://www.googleapis.com/x', { fetchImpl }), { name: 'TimeoutError' });
  } finally {
    AbortSignal.timeout = realTimeout;
  }
});
