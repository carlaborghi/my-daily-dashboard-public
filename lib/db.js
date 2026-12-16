// Acceso a Supabase desde el servidor (service role). Nunca se usa en el navegador.
// Todo lo que es de una persona (conexiones, resúmenes, reglas, mails, ajustes) se lee y escribe por usuario.
import { createClient } from '@supabase/supabase-js';
import { encrypt, decrypt } from './crypto.js';
import { defaultLabel, nextColor, withDefaultLabels } from './view.js';

let client;
function db() {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
    client = createClient(url, key, { auth: { persistSession: false } });
  }
  return client;
}

const check = ({ data, error }) => {
  if (error) throw new Error(`Supabase: ${error.message}`);
  return data;
};

// ---- Usuarios ----
const USER_FIELDS = 'id, email, name, role, active, must_change_password, session_version, last_login_at, created_at';

export async function getUserById(id) {
  return check(await db().from('users').select(USER_FIELDS).eq('id', id).maybeSingle());
}

/** Usuario con lo necesario para el login (hash y bloqueo). */
export async function getUserForLogin(email) {
  return check(await db().from('users').select(`${USER_FIELDS}, password_hash, failed_logins, locked_until`).eq('email', email).maybeSingle());
}

/** Admin creado por la migración que todavía no tiene mail ni contraseña. */
export async function getUnclaimedAdmin() {
  return check(await db().from('users').select('id').eq('role', 'admin').is('password_hash', null).order('id').limit(1).maybeSingle());
}

export async function updateUser(id, fields) {
  check(await db().from('users').update(fields).eq('id', id));
}

/** Todos los usuarios con qué cuentas tienen conectadas, Telegram incluido (para la pantalla Usuarios). */
export async function listUsers() {
  const [users, conns, telegram] = await Promise.all([
    db().from('users').select(USER_FIELDS).order('id').then(check),
    db().from('connections').select('user_id, provider').then(check),
    db().from('settings').select('user_id, chat:value->>chatId').eq('key', 'telegram').then(check),
  ]);
  return users.map((u) => withTelegram(u, conns, telegram));
}

/** Arma las conexiones de un usuario: sus cuentas y 'telegram' si tiene un chat vinculado. */
export function withTelegram(u, conns, telegram) {
  const connections = conns.filter((c) => c.user_id === u.id).map((c) => c.provider);
  if (telegram.some((t) => t.user_id === u.id && t.chat)) connections.push('telegram');
  return { ...u, connections };
}

export async function getUserByEmail(email) {
  return check(await db().from('users').select('id').eq('email', email).maybeSingle());
}

export async function createUser(fields) {
  return check(await db().from('users').insert(fields).select(USER_FIELDS).single());
}

export async function listActiveUserIds() {
  return check(await db().from('users').select('id').eq('active', true).not('password_hash', 'is', null).order('id')).map((u) => u.id);
}

/** Admins activos (reciben el aviso si falla la tarea diaria). */
export async function listActiveAdminIds() {
  return check(await db().from('users').select('id').eq('role', 'admin').eq('active', true).order('id')).map((u) => u.id);
}

// ---- Intentos de login fallidos por conexión (ver lib/login-guard.js) ----
export async function countLoginFailures(ipHash, since) {
  const { count, error } = await db().from('login_attempts').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('at', since);
  if (error) throw new Error(`Supabase: ${error.message}`);
  return count || 0;
}

export async function recordLoginFailure(ipHash) {
  check(await db().from('login_attempts').insert({ ip_hash: ipHash }));
}

// ---- Conexiones (Google: refresh token; iCloud: contraseña de app). El secreto se guarda cifrado ----
// Un usuario puede tener varias cuentas del mismo proveedor (por ejemplo, varios Gmail): se distinguen por el mail.
const CONN_FIELDS = 'provider, email, label, label_color, updated_at';
const toAccount = (row) => ({ provider: row.provider, email: row.email, label: row.label || null, color: row.label_color || null, connectedAt: row.updated_at });

/**
 * Guarda (o renueva) el acceso de una cuenta. Si ya existía, conserva su etiqueta;
 * si es nueva, le pone la etiqueta por defecto («Gmail», «Gmail 2»… o «iCloud») y un color libre. Devuelve true si es nueva.
 */
export async function saveConnection(userId, provider, { email, refreshToken }) {
  const accounts = await listAccounts(userId);
  const isNew = !accounts.some((a) => a.provider === provider && a.email === email);
  const row = { user_id: userId, provider, email, refresh_token_enc: encrypt(refreshToken), updated_at: new Date().toISOString() };
  if (isNew) {
    row.label = defaultLabel(provider, accounts.map((a) => a.label));
    row.label_color = nextColor(accounts.map((a) => a.color));
  }
  check(await db().from('connections').upsert(row, { onConflict: 'user_id,provider,email' }));
  return isNew;
}

/** Cuentas conectadas de un proveedor, con su secreto descifrado (solo para el servidor). */
export async function getConnections(userId, provider) {
  const rows = check(await db().from('connections').select('*').eq('user_id', userId).eq('provider', provider).order('updated_at'));
  return rows.map((row) => ({ ...toAccount(row), refreshToken: decrypt(row.refresh_token_enc) }));
}

/** Todas las cuentas del usuario, sin secretos (para mostrar). Las que no tienen etiqueta muestran la de por defecto. */
export async function listAccounts(userId) {
  const rows = check(await db().from('connections').select(CONN_FIELDS).eq('user_id', userId).order('provider').order('updated_at'));
  return withDefaultLabels(rows.map(toAccount));
}

export async function setAccountLabel(userId, provider, email, { label, color }) {
  const rows = check(await db().from('connections').update({ label, label_color: color }).eq('user_id', userId).eq('provider', provider).eq('email', email).select('email'));
  return rows.length > 0;
}

/** Borra una cuenta (con `email`) o todas las del proveedor (sin `email`). */
export async function deleteConnection(userId, provider, email = null) {
  let q = db().from('connections').delete().eq('user_id', userId).eq('provider', provider);
  if (email) q = q.eq('email', email);
  check(await q);
}

// ---- Resúmenes ----
export async function saveDigest(userId, day, data) {
  check(await db().from('digests').upsert({ user_id: userId, day, data, generated_at: new Date().toISOString() }));
}

export async function getLatestDigest(userId) {
  return check(await db().from('digests').select('day, data, generated_at').eq('user_id', userId).order('day', { ascending: false }).limit(1).maybeSingle());
}

/** El último resumen guardado entre `from` (incluido) y `to` (excluido), o null. */
export async function getLastDigestBetween(userId, from, to) {
  const row = check(await db().from('digests').select('data').eq('user_id', userId).gte('day', from).lt('day', to).order('day', { ascending: false }).limit(1).maybeSingle());
  return row ? row.data : null;
}

/** Borra resúmenes y estados de mails (de todos) anteriores a `day` (AAAA-MM-DD): no se guardan datos de mails más de lo necesario. */
export async function deleteOldData(day) {
  check(await db().from('digests').delete().lt('day', day));
  check(await db().from('mail_state').delete().lt('updated_at', `${day}T00:00:00Z`));
  check(await db().from('login_attempts').delete().lt('at', `${day}T00:00:00Z`));
}

// ---- Reglas ----
export async function listRules(userId) {
  return check(await db().from('rules').select('id, kind, value').eq('user_id', userId).order('created_at'));
}

export async function addRule(userId, kind, value) {
  return check(await db().from('rules').upsert({ user_id: userId, kind, value }, { onConflict: 'user_id,kind,value' }).select('id, kind, value').single());
}

export async function deleteRule(userId, id) {
  check(await db().from('rules').delete().eq('user_id', userId).eq('id', id));
}

// ---- Estado de mails (hecho / pospuesto) ----
export async function listMailState(userId) {
  return check(await db().from('mail_state').select('mail_id, state, until').eq('user_id', userId));
}

export async function setMailState(userId, mailId, state, until = null) {
  check(await db().from('mail_state').upsert({ user_id: userId, mail_id: mailId, state, until, updated_at: new Date().toISOString() }));
}

export async function clearMailState(userId, mailId) {
  check(await db().from('mail_state').delete().eq('user_id', userId).eq('mail_id', mailId));
}

// ---- Ajustes ----
export async function getSetting(userId, key, fallback = null) {
  const row = check(await db().from('settings').select('value').eq('user_id', userId).eq('key', key).maybeSingle());
  return row ? row.value : fallback;
}

export async function setSetting(userId, key, value) {
  check(await db().from('settings').upsert({ user_id: userId, key, value }));
}
