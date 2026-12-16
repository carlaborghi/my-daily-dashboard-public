// Utilidades comunes de los endpoints.
import { readSession, clearCookie, json, isDemo } from './auth.js';
import { localDate, addDays } from './time.js';

export { json };

/**
 * Envuelve un handler: exige sesión de un usuario activo, chequea el origen en los POST/DELETE y atrapa errores.
 * El handler recibe (request, user). Con { admin: true } solo deja pasar a los admins.
 */
export function guard(handler, { admin = false } = {}) {
  return async (request) => {
    try {
      const user = await currentUser(request);
      if (!user) return json({ error: 'Tenés que iniciar sesión.' }, 401, { 'set-cookie': clearCookie() });
      // Con contraseña temporal, lo único que puede hacer es cambiarla (api/login.js PATCH)
      if (user.must_change_password) return json({ error: 'Cambiá tu contraseña temporal para seguir.', mustChangePassword: true }, 403);
      if (admin && user.role !== 'admin') return json({ error: 'No tenés permiso para esto.' }, 403);
      if (request.method !== 'GET' && !sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
      return await handler(request, user);
    } catch (err) {
      console.error(err);
      return json({ error: 'Algo salió mal. Probá de nuevo en un rato.' }, 500);
    }
  };
}

/**
 * Usuario de la sesión, leído de la base en cada pedido: si lo desactivan, lo borran o le cierran
 * las sesiones (sube session_version), deja de entrar enseguida.
 */
export async function currentUser(request) {
  const session = await readSession(request);
  if (!session) return null;
  const id = session.userId;
  if (isDemo()) return { id, email: 'demo@ejemplo.com', name: 'Demo', role: 'admin', active: true, session_version: 0 };
  const { getUserById } = await import('./db.js');
  const user = await getUserById(id);
  return user?.active && (user.session_version ?? 0) === session.version ? user : null;
}

/**
 * Usuario sobre el que se trabaja: el propio, o el de ?user=<id> si quien pide es admin
 * (la pantalla Conexiones de cada usuario). Devuelve el id o una Response de error.
 */
export async function targetUserId(request, me) {
  const raw = new URL(request.url).searchParams.get('user');
  if (raw === null || Number(raw) === me.id) return me.id;
  if (me.role !== 'admin') return json({ error: 'No tenés permiso para esto.' }, 403);
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return json({ error: 'Ese usuario no existe.' }, 404);
  const { getUserById } = await import('./db.js');
  return (await getUserById(id)) ? id : json({ error: 'Ese usuario no existe.' }, 404);
}

/**
 * Freno contra pedidos armados desde otro sitio (CSRF). Si viene Origin, tiene que ser el nuestro.
 * Si no viene, se mira Sec-Fetch-Site (lo mandan todos los navegadores actuales): solo se acepta el mismo sitio.
 * Sin ninguno de los dos no es un navegador (no lleva la cookie de nadie por su cuenta), así que se deja pasar.
 */
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  if (origin) return origin === new URL(request.url).origin;
  const site = request.headers.get('sec-fetch-site');
  return !site || site === 'same-origin' || site === 'none';
}

export async function body(request) {
  const type = request.headers.get('content-type') || '';
  if (type.includes('application/json')) return request.json().catch(() => ({}));
  if (type.includes('form')) return Object.fromEntries(await request.formData());
  return {};
}

export const isLocal = () => (process.env.APP_URL || '').startsWith('http://localhost');

export const today = () => localDate();
export const tomorrow = () => addDays(localDate(), 1);
