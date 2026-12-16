import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.APP_PASSWORD = 'clave-de-prueba';
const auth = await import('../lib/auth.js');

test('la contraseña correcta pasa y la incorrecta no', async () => {
  assert.equal(await auth.checkPassword('clave-de-prueba'), true);
  assert.equal(await auth.checkPassword('otra'), false);
  assert.equal(await auth.checkPassword(undefined), false);
});

test('la sesión firmada lleva el usuario y vence', async () => {
  const now = Date.UTC(2026, 11, 8);
  const s = await auth.createSession(7, 2, now);
  assert.deepEqual(await auth.verifySession(s, now), { userId: 7, version: 2 });
  assert.equal(await auth.verifySession(s, now + 31 * 86400e3), null);
  const [uid, ver, exp, sig] = s.split('.');
  assert.equal(await auth.verifySession(`${uid}.${ver}.${Number(exp) + 999}.${sig}`, now), null, 'no se puede alargar el vencimiento');
  assert.equal(await auth.verifySession(`1.${ver}.${exp}.${sig}`, now), null, 'no se puede cambiar de usuario');
  assert.equal(await auth.verifySession(`${uid}.3.${exp}.${sig}`, now), null, 'no se puede cambiar la versión');
  assert.equal(await auth.verifySession(`${exp}.${sig}`, now), null, 'las sesiones viejas (sin usuario) ya no valen');
  assert.equal(await auth.verifySession('basura', now), null);
  // Las cookies de antes de la versión de sesión ("<id>.<vence>.<firma>") valen como versión 0
  const { createHmac } = await import('node:crypto');
  const legacySig = createHmac('sha256', process.env.SESSION_SECRET).update(`session:7:${exp}`).digest('base64url');
  assert.deepEqual(await auth.verifySession(`7.${exp}.${legacySig}`, now), { userId: 7, version: 0 });
  await assert.rejects(auth.createSession(0, now));
});

test('lee la cookie de sesión del request', async () => {
  const r = new Request('http://x/', { headers: { cookie: 'a=1; mdd_session=abc.def' } });
  assert.equal(auth.readCookie(r), 'abc.def');
});

test('solo el login, la privacidad, los assets y el cron son públicos', () => {
  assert.ok(auth.isPublicPath('/login.html'));
  assert.ok(auth.isPublicPath('/api/login'));
  assert.ok(auth.isPublicPath('/privacidad.html'));
  assert.ok(auth.isPublicPath('/assets/app.css'));
  assert.ok(auth.isPublicPath('/api/cron/daily'));
  assert.ok(!auth.isPublicPath('/index.html'));
  assert.ok(!auth.isPublicPath('/api/today'));
});

test('sameOrigin: rechaza pedidos de otro sitio aunque no traigan Origin', async () => {
  const { sameOrigin } = await import('../lib/http.js');
  const req = (headers) => new Request('https://app.test/api/x', { method: 'POST', headers });
  assert.equal(sameOrigin(req({ origin: 'https://app.test' })), true);
  assert.equal(sameOrigin(req({ origin: 'https://malo.test' })), false);
  assert.equal(sameOrigin(req({ 'sec-fetch-site': 'same-origin' })), true);
  assert.equal(sameOrigin(req({ 'sec-fetch-site': 'cross-site' })), false);
  assert.equal(sameOrigin(req({ 'sec-fetch-site': 'same-site' })), false);
  assert.equal(sameOrigin(req({})), true);
});

test('ipKey: misma IP, misma firma; no deja ver la IP', async () => {
  const a = await auth.ipKey('203.0.113.5');
  assert.equal(a, await auth.ipKey('203.0.113.5'));
  assert.notEqual(a, await auth.ipKey('203.0.113.6'));
  assert.ok(!a.includes('203'));
});

test('clientIp: usa x-real-ip o el primero de x-forwarded-for', () => {
  const req = (headers) => new Request('https://app.test/', { headers });
  assert.equal(auth.clientIp(req({ 'x-real-ip': '203.0.113.5' })), '203.0.113.5');
  assert.equal(auth.clientIp(req({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' })), '203.0.113.7');
  assert.equal(auth.clientIp(req({})), 'desconocida');
});
