// Google Calendar y Gmail con la API REST (solo lectura).
import { mapLimit } from './async.js';

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/gmail.readonly',
  'openid',
  'email',
];

// Si Google no responde en este tiempo, la llamada falla y el resumen sigue con las demás fuentes
export const GOOGLE_TIMEOUT_MS = 15000;

function env(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

export function redirectUri() {
  return `${env('APP_URL').replace(/\/$/, '')}/api/google/callback`;
}

export function authUrl(state) {
  const p = new URLSearchParams({
    client_id: env('GOOGLE_CLIENT_ID'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account', // refresh token siempre y elegir cuenta (se pueden conectar varias)
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('GOOGLE_CLIENT_ID'), client_secret: env('GOOGLE_CLIENT_SECRET'), ...params }),
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google OAuth: ${data.error || res.status}`);
  return data;
}

/** Cambia el código de autorización por tokens. Devuelve { refreshToken, accessToken, email }. */
export async function exchangeCode(code) {
  const t = await tokenRequest({ code, grant_type: 'authorization_code', redirect_uri: redirectUri() });
  let email = null;
  if (t.id_token) {
    const payload = JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString('utf8'));
    email = payload.email ? payload.email.toLowerCase() : null;
  }
  return { refreshToken: t.refresh_token, accessToken: t.access_token, email };
}

export async function accessTokenFrom(refreshToken) {
  const t = await tokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' });
  return t.access_token;
}

export async function api(token, url, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Google API ${res.status} en ${new URL(url).pathname}`);
  return res.json();
}

/** Eventos de todos los calendarios visibles entre dos instantes. */
export async function listEvents(token, timeMin, timeMax) {
  const cals = await api(token, 'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader');
  const visible = (cals.items || []).filter((c) => c.selected !== false && !c.hidden);
  const all = await Promise.all(
    visible.map(async (cal) => {
      const p = new URLSearchParams({ timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
      const data = await api(token, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${p}`);
      return (data.items || [])
        .filter((e) => e.status !== 'cancelled')
        .filter((e) => !(e.attendees || []).some((a) => a.self && a.responseStatus === 'declined'))
        .map((e) => toEvent(e, cal));
    }),
  );
  return all.flat().sort((a, b) => a.start.localeCompare(b.start));
}

function toEvent(e, cal) {
  const allDay = !e.start.dateTime;
  const video = e.hangoutLink || (e.conferenceData?.entryPoints || []).find((p) => p.entryPointType === 'video')?.uri || null;
  return {
    id: e.id,
    source: 'google',
    calendar: cal.summaryOverride || cal.summary || 'Google',
    title: e.summary || '(Sin título)',
    location: e.location || '',
    start: e.start.dateTime || e.start.date,
    end: e.end.dateTime || e.end.date,
    allDay,
    link: e.htmlLink || null,
    video,
  };
}

const header = (msg, name) => (msg.payload?.headers || []).find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

/** «"Ana Paz" <ana@x.com>» → { name, email }. Sin nombre, usa el mail. */
function parseAddress(raw) {
  const match = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  return { name: (match ? match[1] || match[2] : raw).trim(), email: (match ? match[2] : raw).trim().toLowerCase() };
}

/** Nombres de una lista de destinatarios (las comas entre comillas no separan). */
export const recipientNames = (raw) => (raw.match(/(?:"[^"]*"|[^,"])+/g) || []).map((a) => parseAddress(a).name).filter(Boolean);

/** Mails sin leer del inbox de los últimos días. */
export async function listMails(token, { days = 2, max = 40, email = null } = {}) {
  // Con el mail en la URL, Gmail abre la cuenta correcta aunque tengas varias
  const box = email ? encodeURIComponent(email) : '0';
  const p = new URLSearchParams({ q: `in:inbox is:unread newer_than:${days}d`, maxResults: String(max) });
  const list = await api(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages?${p}`);
  const ids = (list.messages || []).map((m) => m.id);
  const meta = 'format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=List-Unsubscribe';
  const msgs = await Promise.all(ids.map((id) => api(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?${meta}`)));
  return msgs.map((m) => {
    const from = parseAddress(header(m, 'From'));
    return {
      id: m.id,
      account: 'gmail',
      fromName: from.name,
      fromEmail: from.email,
      subject: header(m, 'Subject') || '(Sin asunto)',
      snippet: decodeEntities(m.snippet || ''),
      date: new Date(Number(m.internalDate)).toISOString(),
      labels: m.labelIds || [],
      newsletter: Boolean(header(m, 'List-Unsubscribe')),
      link: `https://mail.google.com/mail/u/${box}/#inbox/${m.threadId}`,
    };
  });
}

// Promociones y redes no dicen en qué se trabajó (los newsletters se sacan después, por su encabezado)
const BOXES = { sent: 'in:sent', received: '-in:sent -in:drafts -in:chats -category:promotions -category:social' };
const MAILS_AT_ONCE = 10;

/**
 * Mails enviados y recibidos (leídos o no) entre dos instantes, para repasar una semana.
 * Solo trae lo que se muestra: con quién, asunto, fecha y enlace. `limited`: hubo más de `max` en alguna de las dos listas.
 */
export async function listMailsBetween(token, from, to, { max = 100, email = null, fetchImpl } = {}) {
  const user = email ? encodeURIComponent(email) : '0';
  const meta = 'format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=List-Unsubscribe';
  const seconds = (d) => Math.floor(d.getTime() / 1000);
  const listBox = async (box) => {
    const p = new URLSearchParams({ q: `${BOXES[box]} after:${seconds(from) - 1} before:${seconds(to)}`, maxResults: String(max) });
    const list = await api(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages?${p}`, { fetchImpl });
    const msgs = await mapLimit(list.messages || [], MAILS_AT_ONCE, ({ id }) => api(token, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?${meta}`, { fetchImpl }));
    const mails = msgs
      .filter((m) => Number(m.internalDate) >= from.getTime() && Number(m.internalDate) < to.getTime())
      .filter((m) => box === 'sent' || !header(m, 'List-Unsubscribe'))
      .map((m) => ({
        id: m.id,
        account: 'gmail',
        people: box === 'sent' ? recipientNames(header(m, 'To')) : [parseAddress(header(m, 'From')).name],
        subject: header(m, 'Subject') || '(Sin asunto)',
        date: new Date(Number(m.internalDate)).toISOString(),
        // «all» y no «inbox»: puede estar archivado o ser un enviado
        link: `https://mail.google.com/mail/u/${user}/#all/${m.threadId}`,
      }));
    return { mails, limited: Boolean(list.nextPageToken) };
  };
  const [sent, received] = await Promise.all([listBox('sent'), listBox('received')]);
  return { sent: sent.mails, received: received.mails, limited: sent.limited || received.limited };
}

function decodeEntities(s) {
  return s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
