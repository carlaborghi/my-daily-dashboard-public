// Sesión de cada usuario: cookie firmada con HMAC (Web Crypto, sirve en Node y en Edge).
export const COOKIE = 'mdd_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 días

const enc = new TextEncoder();

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  // base64url sin Buffer, para que funcione también en el middleware (Edge)
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Compara dos textos sin cortar en el primer caracter distinto. */
export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('Falta SESSION_SECRET (mínimo 32 caracteres)');
  return s;
}

/** Compara con APP_PASSWORD (solo para el primer ingreso del admin, ver lib/users.js). */
export async function checkPassword(password) {
  const expected = process.env.APP_PASSWORD;
  if (!expected || typeof password !== 'string') return false;
  // Se comparan las firmas para que el largo de la contraseña no influya en el tiempo
  const [a, b] = await Promise.all([hmac(secret(), password), hmac(secret(), expected)]);
  return safeEqual(a, b);
}

/**
 * Crea el valor de la cookie: "<id de usuario>.<versión>.<vence>.<firma>".
 * La versión es users.session_version: al subirla, todas las cookies anteriores dejan de valer.
 */
export async function createSession(userId, version = 0, now = Date.now()) {
  if (!Number.isInteger(userId) || userId <= 0) throw new Error('Usuario inválido');
  if (!Number.isInteger(version) || version < 0) throw new Error('Versión de sesión inválida');
  const exp = Math.floor(now / 1000) + MAX_AGE;
  return `${userId}.${version}.${exp}.${await hmac(secret(), `session:${userId}:${version}:${exp}`)}`;
}

/**
 * Devuelve { userId, version } de la sesión, o null si la cookie no es válida o venció.
 * Las cookies de antes (sin versión: "<id>.<vence>.<firma>") valen como versión 0, para no sacar a nadie al publicar.
 */
export async function verifySession(value, now = Date.now()) {
  const parts = (value || '').split('.');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const [uid, ver, exp, sig] = parts.length === 4 ? parts : [parts[0], null, parts[1], parts[2]];
  if (!/^\d+$/.test(uid) || (ver !== null && !/^\d+$/.test(ver)) || !/^\d+$/.test(exp) || +exp < Math.floor(now / 1000)) return null;
  const signed = ver === null ? `session:${uid}:${exp}` : `session:${uid}:${ver}:${exp}`;
  return safeEqual(sig, await hmac(secret(), signed)) ? { userId: Number(uid), version: Number(ver ?? 0) } : null;
}

/** Firma de la IP para el freno de intentos de login: sirve para contar, pero no permite recuperar la IP. */
export async function ipKey(ip) {
  return hmac(secret(), `ip:${ip}`);
}

export function readCookie(request, name = COOKIE) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function sessionCookie(value, { secure = true } = {}) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure ? '; Secure' : ''}`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;
}

/** Sesión de la cookie (solo verifica la firma; si sigue activa y vigente lo chequea lib/http.js). */
export async function readSession(request) {
  return verifySession(readCookie(request));
}

export async function isAuthed(request) {
  return (await readSession(request)) !== null;
}

/** IP de quien pide. En Vercel la pone la plataforma (x-real-ip / x-forwarded-for); no la puede falsear el navegador. */
export function clientIp(request) {
  return request.headers.get('x-real-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconocida';
}

/** Modo demo (datos de ejemplo, sin base). Solo en local: en Vercel se ignora aunque alguien cargue DEMO=1. */
export const isDemo = () => process.env.DEMO === '1' && !process.env.VERCEL;

/** Rutas que no piden sesión. */
export function isPublicPath(pathname) {
  return (
    pathname === '/login.html' ||
    pathname === '/privacidad.html' || // la pide Google para publicar la app
    pathname === '/api/login' ||
    pathname.startsWith('/api/cron/') || // usa CRON_SECRET
    pathname.startsWith('/assets/')
  );
}

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
