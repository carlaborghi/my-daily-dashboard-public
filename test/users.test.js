import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'x'.repeat(40);
const { hashPassword, verifyPassword } = await import('../lib/password.js');
const { login, publicUser } = await import('../lib/users.js');
const { MAX_FAILS } = await import('../lib/login-guard.js');

// Base falsa en memoria con las mismas funciones que usa lib/users.js
function fakeDb(users) {
  const rows = users.map((u, i) => ({ id: i + 1, active: true, failed_logins: 0, locked_until: null, must_change_password: false, ...u }));
  return {
    rows,
    getUserForLogin: async (email) => rows.find((u) => u.email === email) || null,
    getUserById: async (id) => rows.find((u) => u.id === id) || null,
    getUnclaimedAdmin: async () => rows.find((u) => u.role === 'admin' && !u.password_hash) || null,
    updateUser: async (id, fields) => Object.assign(rows.find((u) => u.id === id), fields),
    attempts: [],
    countLoginFailures: async function (ip, since) { return this.attempts.filter((a) => a.ip === ip && a.at >= since).length; },
    recordLoginFailure: async function (ip) { this.attempts.push({ ip, at: new Date(now).toISOString() }); },
  };
}

const now = Date.parse('2026-12-09T12:00:00Z');
const hash = await hashPassword('clave-de-prueba-1');

test('el hash no guarda la contraseña y se verifica', async () => {
  assert.ok(!hash.includes('clave-de-prueba-1'));
  assert.notEqual(hash, await hashPassword('clave-de-prueba-1'), 'cada hash lleva su propia sal');
  assert.equal(await verifyPassword('clave-de-prueba-1', hash), true);
  assert.equal(await verifyPassword('otra-clave-123', hash), false);
  assert.equal(await verifyPassword('clave-de-prueba-1', null), false);
  await assert.rejects(hashPassword('corta'), /al menos 10/);
});

test('entra con mail (sin importar mayúsculas) y contraseña correctos', async () => {
  const db = fakeDb([{ email: 'ana@ejemplo.com', name: 'Ana', role: 'user', password_hash: hash }]);
  const r = await login({ email: ' Ana@Ejemplo.com ', password: 'clave-de-prueba-1' }, db, now);
  assert.equal(r.user.id, 1);
  assert.ok(db.rows[0].last_login_at);
  assert.deepEqual(publicUser(r.user), { id: 1, email: 'ana@ejemplo.com', name: 'Ana', role: 'user', mustChangePassword: false });
});

test('mail inexistente y contraseña incorrecta dan el mismo error', async () => {
  const db = fakeDb([{ email: 'ana@ejemplo.com', name: 'Ana', role: 'user', password_hash: hash }]);
  const a = await login({ email: 'nadie@ejemplo.com', password: 'clave-de-prueba-1' }, db, now);
  const b = await login({ email: 'ana@ejemplo.com', password: 'otra-clave-123' }, db, now);
  assert.deepEqual(a, b);
  assert.equal(a.status, 401);
});

test('bloquea la cuenta después de varios intentos fallidos', async () => {
  const db = fakeDb([{ email: 'ana@ejemplo.com', name: 'Ana', role: 'user', password_hash: hash }]);
  let r;
  for (let i = 0; i < MAX_FAILS; i++) r = await login({ email: 'ana@ejemplo.com', password: 'otra-clave-123' }, db, now);
  assert.equal(r.status, 429);
  // Bloqueada: ni con la contraseña correcta entra
  r = await login({ email: 'ana@ejemplo.com', password: 'clave-de-prueba-1' }, db, now);
  assert.equal(r.status, 429);
  // Al vencer el bloqueo entra y el contador vuelve a cero
  r = await login({ email: 'ana@ejemplo.com', password: 'clave-de-prueba-1' }, db, now + 16 * 60000);
  assert.ok(r.user);
  assert.equal(db.rows[0].failed_logins, 0);
});

test('una cuenta desactivada no entra', async () => {
  const db = fakeDb([{ email: 'ana@ejemplo.com', name: 'Ana', role: 'user', password_hash: hash, active: false }]);
  const r = await login({ email: 'ana@ejemplo.com', password: 'clave-de-prueba-1' }, db, now);
  assert.equal(r.status, 403);
});

test('el admin de la migración se reclama una sola vez con ADMIN_EMAIL y APP_PASSWORD', async () => {
  process.env.ADMIN_EMAIL = 'Admin@Ejemplo.com';
  process.env.APP_PASSWORD = 'clave-vieja-del-dashboard';
  const db = fakeDb([{ email: null, name: 'Admin', role: 'admin', password_hash: null }]);

  assert.equal((await login({ email: 'otro@ejemplo.com', password: 'clave-vieja-del-dashboard' }, db, now)).status, 401, 'otro mail no lo reclama');
  assert.equal((await login({ email: 'admin@ejemplo.com', password: 'cualquier-otra-1' }, db, now)).status, 401, 'otra contraseña no lo reclama');

  const r = await login({ email: 'admin@ejemplo.com', password: 'clave-vieja-del-dashboard' }, db, now);
  assert.equal(r.user.role, 'admin');
  assert.equal(db.rows[0].email, 'admin@ejemplo.com');
  assert.equal(await verifyPassword('clave-vieja-del-dashboard', db.rows[0].password_hash), true);

  // Ya reclamado: APP_PASSWORD deja de importar
  process.env.APP_PASSWORD = 'otra-clave-nueva';
  assert.equal((await login({ email: 'admin@ejemplo.com', password: 'otra-clave-nueva' }, db, now)).status, 401);
  delete process.env.ADMIN_EMAIL;
  delete process.env.APP_PASSWORD;
});

test('pide mail y contraseña', async () => {
  const db = fakeDb([]);
  assert.equal((await login({ email: 'no-es-mail', password: 'x' }, db, now)).status, 400);
  assert.equal((await login({ email: 'ana@ejemplo.com', password: '' }, db, now)).status, 400);
});

test('valida los datos de alta y edición de usuarios', async () => {
  const { validateUserInput } = await import('../lib/users.js');
  assert.deepEqual(validateUserInput({ name: ' Ana ', email: 'ANA@ejemplo.com' }).fields, { name: 'Ana', email: 'ana@ejemplo.com', role: 'user' });
  assert.match(validateUserInput({ name: '', email: 'ana@ejemplo.com' }).error, /nombre/);
  assert.match(validateUserInput({ name: 'Ana', email: 'no-es-mail' }).error, /mail/);
  assert.match(validateUserInput({ name: 'Ana', email: 'ana@ejemplo.com', role: 'jefe' }).error, /Rol/);
  // En la edición solo se tocan los campos que vienen
  assert.deepEqual(validateUserInput({ active: false }, { partial: true }).fields, { active: false });
  assert.match(validateUserInput({ active: 'no' }, { partial: true }).error, /Estado/);
});

test('la contraseña temporal es fácil de dictar y distinta cada vez', async () => {
  const { tempPassword } = await import('../lib/password.js');
  const a = tempPassword();
  assert.match(a, /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
  assert.notEqual(a, tempPassword());
});

test('solo un admin puede trabajar sobre otro usuario', async () => {
  const { targetUserId } = await import('../lib/http.js');
  const req = (q) => new Request(`http://x/api/rules${q}`);
  assert.equal(await targetUserId(req(''), { id: 5, role: 'user' }), 5);
  assert.equal(await targetUserId(req('?user=5'), { id: 5, role: 'user' }), 5);
  const denied = await targetUserId(req('?user=6'), { id: 5, role: 'user' });
  assert.equal(denied.status, 403);
  assert.equal((await targetUserId(req('?user=abc'), { id: 1, role: 'admin' })).status, 404);
});

test('contraseñas demasiado largas: no se guardan ni se comparan', async () => {
  const { MAX_LENGTH } = await import('../lib/password.js');
  const long = 'a'.repeat(MAX_LENGTH + 1);
  await assert.rejects(hashPassword(long));
  const hash = await hashPassword('clave-de-prueba-1');
  assert.equal(await verifyPassword(long, hash), false);
});

test('freno por conexión: muchos intentos fallidos desde la misma IP, aunque sean a cuentas distintas', async () => {
  const { IP_MAX_FAILS } = await import('../lib/login-guard.js');
  const db = fakeDb([{ email: 'ana@ejemplo.com', name: 'Ana', role: 'user', password_hash: hash }]);
  for (let i = 0; i < IP_MAX_FAILS; i++) {
    const r = await login({ email: `nadie${i}@ejemplo.com`, password: 'otra-clave-123' }, db, now, { ip: 'ip-1' });
    assert.equal(r.status, 401);
  }
  const blocked = await login({ email: 'ana@ejemplo.com', password: 'clave-de-prueba-1' }, db, now, { ip: 'ip-1' });
  assert.equal(blocked.status, 429, 'ni con la contraseña correcta entra desde esa conexión');
  assert.ok(!db.rows[0].last_login_at);
  const other = await login({ email: 'ana@ejemplo.com', password: 'clave-de-prueba-1' }, db, now, { ip: 'ip-2' });
  assert.ok(other.user, 'desde otra conexión entra normal');
  const later = await login({ email: 'ana@ejemplo.com', password: 'clave-de-prueba-1' }, db, now + 16 * 60000, { ip: 'ip-1' });
  assert.ok(later.user, 'pasada la ventana, se destraba');
});

test('freno por conexión: los datos incompletos no cuentan como intento', async () => {
  const db = fakeDb([]);
  await login({ email: 'no-es-mail', password: 'x' }, db, now, { ip: 'ip-1' });
  assert.equal(db.attempts.length, 0);
});

test('las conexiones de un usuario suman Telegram solo si tiene un chat vinculado', async () => {
  const { withTelegram } = await import('../lib/db.js');
  const conns = [{ user_id: 1, provider: 'google' }, { user_id: 1, provider: 'icloud' }, { user_id: 2, provider: 'google' }];
  const telegram = [{ user_id: 1, chat: '123' }, { user_id: 2, chat: null }];
  assert.deepEqual(withTelegram({ id: 1 }, conns, telegram).connections, ['google', 'icloud', 'telegram']);
  assert.deepEqual(withTelegram({ id: 2 }, conns, telegram).connections, ['google']);
  assert.deepEqual(withTelegram({ id: 3 }, conns, telegram).connections, []);
});
