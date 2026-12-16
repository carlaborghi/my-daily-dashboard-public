// Login con mail y contraseña. Roles: 'user' y 'admin'.
import { checkPassword } from './auth.js';
import { hashPassword, verifyPassword, MAX_LENGTH } from './password.js';
import { lockedMinutes, registerFailure, IP_MAX_FAILS, IP_WINDOW_MINUTES, ipWindowStart } from './login-guard.js';

export const ROLES = ['user', 'admin'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

/** Lo que se puede mostrar de un usuario (sin hash ni datos de bloqueo). */
export const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, mustChangePassword: Boolean(u.must_change_password) });

const WRONG = { status: 401, error: 'El mail o la contraseña no son correctos.' };
const locked = (minutes) => ({ status: 429, minutes, error: `Demasiados intentos. Probá de nuevo en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.` });

/**
 * Primer ingreso del admin: la migración crea el admin sin mail ni contraseña. Entra con ADMIN_EMAIL
 * y la contraseña de siempre (APP_PASSWORD); en ese momento se le guarda el mail y el hash.
 * Después, APP_PASSWORD ya no se usa y se puede borrar.
 */
async function claimAdmin(email, password, db) {
  const adminEmail = normalizeEmail(process.env.ADMIN_EMAIL);
  if (!adminEmail || email !== adminEmail || !(await checkPassword(password))) return null;
  const admin = await db.getUnclaimedAdmin();
  if (!admin) return null;
  await db.updateUser(admin.id, { email, password_hash: await hashPassword(password, { min: 1 }), failed_logins: 0, locked_until: null, last_login_at: new Date().toISOString() });
  return db.getUserById(admin.id);
}

/**
 * Verifica mail y contraseña. Devuelve { user } si entra, o { status, error } si no.
 * `db` recibe las funciones de lib/db.js (así se puede probar sin base).
 * `ip` es la firma de la conexión (ipKey): si viene, se frena a la que acumula demasiados intentos fallidos.
 */
export async function login(input, db, now = Date.now(), { ip = null } = {}) {
  if (ip && (await db.countLoginFailures(ip, ipWindowStart(now))) >= IP_MAX_FAILS) {
    return { status: 429, minutes: IP_WINDOW_MINUTES, error: `Demasiados intentos desde esta conexión. Probá de nuevo en ${IP_WINDOW_MINUTES} minutos.` };
  }
  const result = await checkLogin(input, db, now);
  // Cuenta todo lo que no entra, salvo los datos incompletos (400)
  if (ip && !result.user && result.status !== 400) await db.recordLoginFailure(ip);
  return result;
}

async function checkLogin({ email: rawEmail, password }, db, now) {
  const email = normalizeEmail(rawEmail);
  if (!EMAIL.test(email) || typeof password !== 'string' || !password) return { status: 400, error: 'Ingresá tu mail y tu contraseña.' };
  if (password.length > MAX_LENGTH) return WRONG; // ninguna contraseña guardada puede ser tan larga

  const user = await db.getUserForLogin(email);
  if (!user || !user.password_hash) {
    const claimed = await claimAdmin(email, password, db);
    if (claimed) return { user: claimed };
    await verifyPassword(password, null); // tarda lo mismo que con una cuenta real
    return WRONG;
  }

  const state = { fails: user.failed_logins, lockedUntil: user.locked_until };
  const wait = lockedMinutes(state, now);
  if (wait) return locked(wait); // bloqueada: ni siquiera se compara la contraseña

  if (!(await verifyPassword(password, user.password_hash))) {
    const next = registerFailure(state, now);
    await db.updateUser(user.id, { failed_logins: next.fails, locked_until: next.lockedUntil });
    const min = lockedMinutes(next, now);
    return min ? locked(min) : WRONG;
  }
  if (!user.active) return { status: 403, error: 'Tu cuenta está desactivada. Hablá con quien administra la app.' };

  await db.updateUser(user.id, { failed_logins: 0, locked_until: null, last_login_at: new Date(now).toISOString() });
  return { user };
}

/**
 * Valida los datos de alta o edición de un usuario. Devuelve { fields } listos para la base o { error }.
 * En la edición (`partial`) solo se validan los campos que vienen.
 */
export function validateUserInput(input, { partial = false } = {}) {
  const fields = {};
  if (!partial || 'name' in input) {
    const name = String(input.name || '').trim();
    if (!name || name.length > 80) return { error: 'Ingresá el nombre (hasta 80 caracteres).' };
    fields.name = name;
  }
  if (!partial || 'email' in input) {
    const email = normalizeEmail(input.email);
    if (!EMAIL.test(email) || email.length > 120) return { error: 'Ingresá un mail válido.' };
    fields.email = email;
  }
  if (!partial || 'role' in input) {
    const role = input.role || 'user';
    if (!ROLES.includes(role)) return { error: 'Rol inválido.' };
    fields.role = role;
  }
  if (partial && 'active' in input) {
    if (typeof input.active !== 'boolean') return { error: 'Estado inválido.' };
    fields.active = input.active;
  }
  return { fields };
}

/** Lo que el admin ve de cada usuario en la pantalla Usuarios. */
export const adminUser = (u) => ({
  ...publicUser(u),
  active: u.active,
  lastLoginAt: u.last_login_at,
  createdAt: u.created_at,
  connections: u.connections || [],
});
