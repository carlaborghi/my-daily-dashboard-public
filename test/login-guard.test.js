import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerFailure, lockedMinutes, MAX_FAILS, LOCK_MINUTES } from '../lib/login-guard.js';
import { safeEqual } from '../lib/auth.js';

const now = Date.parse('2026-12-08T12:00:00Z');

test('bloquea después de 5 intentos fallidos', () => {
  let state = { fails: 0, lockedUntil: null };
  for (let i = 1; i < MAX_FAILS; i++) {
    state = registerFailure(state, now);
    assert.equal(lockedMinutes(state, now), 0, `no bloquea en el intento ${i}`);
  }
  state = registerFailure(state, now);
  assert.equal(lockedMinutes(state, now), LOCK_MINUTES);
});

test('el bloqueo vence a los 15 minutos', () => {
  const state = { fails: 0, lockedUntil: new Date(now + LOCK_MINUTES * 60000).toISOString() };
  assert.equal(lockedMinutes(state, now + 14 * 60000), 1);
  assert.equal(lockedMinutes(state, now + LOCK_MINUTES * 60000), 0);
});

test('después de un bloqueo vencido el contador arranca de cero', () => {
  const expired = { fails: 0, lockedUntil: new Date(now - 1000).toISOString() };
  assert.deepEqual(registerFailure(expired, now), { fails: 1, lockedUntil: null });
});

test('estado vacío o roto no bloquea', () => {
  assert.equal(lockedMinutes(null, now), 0);
  assert.equal(lockedMinutes({}, now), 0);
});

test('comparación segura de la clave de la tarea diaria', () => {
  assert.equal(safeEqual('Bearer abc', 'Bearer abc'), true);
  assert.equal(safeEqual('Bearer abd', 'Bearer abc'), false);
  assert.equal(safeEqual('', 'Bearer abc'), false);
});
