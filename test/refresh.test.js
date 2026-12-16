import { test } from 'node:test';
import assert from 'node:assert/strict';

const { mapLimit } = await import('../lib/async.js');

test('mapLimit procesa todo, en orden y sin pasar el límite de tareas a la vez', async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5 * (8 - n)));
    running--;
    return n * 10;
  });
  assert.deepEqual(out, [10, 20, 30, 40, 50, 60, 70]);
  assert.equal(peak, 3);
});

test('mapLimit sin elementos devuelve una lista vacía', async () => {
  assert.deepEqual(await mapLimit([], 3, async () => 1), []);
});
