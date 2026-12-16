// iCloud: calendario por CalDAV y mail por IMAP, con una contraseña de app de Apple. Solo lectura.
import { createDAVClient } from 'tsdav';
import { ImapFlow } from 'imapflow';
import ICAL from 'ical.js';
import { TZ, zonedInstant, isValidTimeZone, localDate, addDays } from './time.js';

const CALDAV_URL = 'https://caldav.icloud.com';
const CARDDAV_URL = 'https://contacts.icloud.com';
const CONTACTS_LINK = 'https://www.icloud.com/contacts/';
const IMAP_HOST = 'imap.mail.me.com';
const CALENDAR_LINK = 'https://www.icloud.com/calendar/';
const MAIL_LINK = 'https://www.icloud.com/mail/';
const VIDEO = /https:\/\/[^\s"<>]*(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|whereby\.com|webex\.com|facetime\.apple\.com)[^\s"<>]*/i;
// Tope de repeticiones que se recorren por evento (un evento diario de hace 10 años son ~3.650)
const MAX_OCCURRENCES = 20000;

/** Usuario para el mail de iCloud: Apple pide la parte antes del @ de la dirección de iCloud Mail. */
export function mailUser(email, override = '') {
  return (override || '').trim() || email.split('@')[0];
}

/** Datos de acceso a iCloud a partir de la conexión guardada (Apple ID y contraseña de app), o null si no hay. */
export function icloudConfig(conn) {
  if (!conn?.email || !conn?.refreshToken) return null;
  // El calendario entra con el Apple ID completo; el mail, con el usuario de iCloud Mail
  return { email: conn.email, password: conn.refreshToken, mailUser: mailUser(conn.email, process.env.ICLOUD_MAIL_USER) };
}

const authError = (err) => /401|403|auth|credential|login|invalid/i.test(String(err?.message || err) + (err?.responseText || '') + (err?.serverResponseCode || ''));

function friendly(err, what) {
  if (authError(err)) return new Error('iCloud rechazó el Apple ID o la contraseña de app: volvé a conectarlo desde Ajustes');
  return new Error(`No se pudo leer ${what} de iCloud (${err?.message || err})`);
}

/* ---------- Calendario ---------- */

const text = (v) => (typeof v === 'string' ? v : v?._cdata || v?._text || '');

/** Prueba el Apple ID y la contraseña de app entrando al calendario. Tira un error claro si no andan. */
export async function verifyIcloud({ email, password }) {
  try {
    await createDAVClient({ serverUrl: CALDAV_URL, credentials: { username: email, password }, authMethod: 'Basic', defaultAccountType: 'caldav' });
  } catch (err) {
    if (authError(err)) throw new Error('iCloud rechazó el Apple ID o la contraseña de app. Revisalos y probá de nuevo.');
    throw friendly(err, 'el calendario');
  }
}

/** Eventos de todos los calendarios de iCloud entre dos instantes. */
export async function listIcloudEvents({ email, password }, timeMin, timeMax) {
  let client;
  try {
    client = await createDAVClient({ serverUrl: CALDAV_URL, credentials: { username: email, password }, authMethod: 'Basic', defaultAccountType: 'caldav' });
  } catch (err) {
    throw friendly(err, 'el calendario');
  }
  // El calendario de cumpleaños de iCloud no viaja por CalDAV: se arma desde los contactos, en paralelo
  const birthdaysP = listIcloudBirthdays({ email, password }, timeMin, timeMax).catch((err) => {
    console.error('No se pudieron leer los cumpleaños de iCloud', err?.message || err);
    return [];
  });
  try {
    const cals = (await client.fetchCalendars()).filter((c) => !c.components || c.components.includes('VEVENT'));
    const all = await Promise.all(
      cals.map(async (cal) => {
        const objs = await client.fetchCalendarObjects({ calendar: cal, timeRange: { start: timeMin.toISOString(), end: timeMax.toISOString() } });
        const calendar = text(cal.displayName) || 'iCloud';
        return objs.flatMap((o) => (o.data ? eventsFromIcs(o.data, { calendar, timeMin, timeMax, email }) : []));
      }),
    );
    const birthdays = await birthdaysP;
    return [...all.flat(), ...birthdays].sort((a, b) => a.start.localeCompare(b.start));
  } catch (err) {
    throw friendly(err, 'el calendario');
  }
}

/** Fecha "aaaa-mm-dd" de un ICAL.Time de día completo. */
const ymd = (t) => `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;

/** Instante real de un ICAL.Time. Si no trae zona conocida, usa la del TZID (si existe) o la del usuario. */
function toInstant(t, tzid) {
  const floating = !t.zone || t.zone === ICAL.Timezone.localTimezone || t.zone.tzid === 'floating';
  if (!floating) return t.toJSDate();
  return zonedInstant(t, isValidTimeZone(tzid) ? tzid : TZ);
}

/** Función pura: convierte un archivo .ics de iCloud en eventos (expande los que se repiten) dentro del rango. */
export function eventsFromIcs(ics, { calendar = 'iCloud', timeMin, timeMax, email = null }) {
  const root = new ICAL.Component(ICAL.parse(ics));
  const vevents = root.getAllSubcomponents('vevent');
  const exceptions = vevents.filter((v) => v.hasProperty('recurrence-id'));
  const masters = vevents.filter((v) => !v.hasProperty('recurrence-id'));
  const uids = new Set(masters.map((v) => v.getFirstPropertyValue('uid')));
  const me = email ? `mailto:${email.toLowerCase()}` : null;
  const out = [];

  const add = (item, startTime, endTime, recurring) => {
    if (String(item.component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') return;
    const declined = me && item.attendees.some((a) => String(a.getFirstValue()).toLowerCase() === me && String(a.getParameter('partstat')).toUpperCase() === 'DECLINED');
    if (declined) return;
    const tzid = item.component.getFirstProperty('dtstart')?.getParameter('tzid');
    const allDay = startTime.isDate;
    const start = allDay ? zonedInstant(startTime) : toInstant(startTime, tzid);
    const end = endTime ? (allDay ? zonedInstant(endTime) : toInstant(endTime, tzid)) : start;
    if (start >= timeMax || (end > start ? end <= timeMin : start < timeMin)) return;
    const blob = [item.location, item.description, item.component.getFirstPropertyValue('url')].filter(Boolean).join(' ');
    out.push({
      id: `icloud:${item.uid}${recurring ? `:${start.toISOString()}` : ''}`,
      source: 'icloud',
      calendar,
      title: item.summary || '(Sin título)',
      location: item.location || '',
      start: allDay ? ymd(startTime) : start.toISOString(),
      end: allDay ? (endTime ? ymd(endTime) : localDate(new Date(start.getTime() + 86400000))) : end.toISOString(),
      allDay,
      link: CALENDAR_LINK,
      video: blob.match(VIDEO)?.[0] || null,
    });
  };

  for (const v of masters) {
    const ev = new ICAL.Event(v);
    for (const ex of exceptions) if (ex.getFirstPropertyValue('uid') === ev.uid) ev.relateException(ex);
    if (!ev.isRecurring()) {
      add(ev, ev.startDate, ev.endDate, false);
      continue;
    }
    const it = ev.iterator();
    for (let next = it.next(), n = 0; next && n < MAX_OCCURRENCES; next = it.next(), n++) {
      const det = ev.getOccurrenceDetails(next);
      const tzid = det.item.component.getFirstProperty('dtstart')?.getParameter('tzid');
      if ((det.startDate.isDate ? zonedInstant(det.startDate) : toInstant(det.startDate, tzid)) >= timeMax) break;
      add(det.item, det.startDate, det.endDate, true);
    }
  }
  // Cambios de una repetición que llegan sin el evento original
  for (const ex of exceptions) {
    if (uids.has(ex.getFirstPropertyValue('uid'))) continue;
    const ev = new ICAL.Event(ex);
    add(ev, ev.startDate, ev.endDate, true);
  }
  return out;
}

/* ---------- Mail ---------- */

/** Busca la parte de texto del mail para armar el fragmento (prefiere texto plano). */
export function textPart(node) {
  if (!node) return null;
  const flat = [];
  const walk = (n) => {
    if (n.childNodes?.length) n.childNodes.forEach(walk);
    else flat.push(n);
  };
  walk(node);
  const usable = (n) => n.disposition !== 'attachment';
  const plain = flat.find((n) => n.type === 'text/plain' && usable(n));
  const html = flat.find((n) => n.type === 'text/html' && usable(n));
  const pick = plain || html;
  if (!pick) return null;
  return { part: pick.part || '1', html: !plain };
}

/** Limpia el texto del cuerpo para mostrar un fragmento corto. */
export function makeSnippet(body, { html = false, max = 200 } = {}) {
  let s = body || '';
  if (html) {
    s = s
      .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }
  s = s
    .split('\n')
    .filter((l) => !l.trim().startsWith('>'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** Función pura: arma un mail con el formato del dashboard a partir de lo que devuelve IMAP. */
export function toMail(msg, snippet = '') {
  const env = msg.envelope || {};
  const from = env.from?.[0] || {};
  const fromEmail = (from.address || '').toLowerCase();
  const key = env.messageId || `${msg.uid}`;
  return {
    id: `icloud:${key}`,
    account: 'icloud',
    fromName: (from.name || fromEmail || '(Sin remitente)').trim(),
    fromEmail,
    subject: env.subject || '(Sin asunto)',
    snippet,
    date: new Date(msg.internalDate || env.date || Date.now()).toISOString(),
    labels: [],
    newsletter: /list-unsubscribe/i.test(msg.headers?.toString() || ''),
    link: MAIL_LINK,
  };
}

async function streamToString(stream, max) {
  const chunks = [];
  let size = 0;
  for await (const c of stream) {
    chunks.push(c);
    size += c.length;
    if (size >= max) break;
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Mails sin leer del inbox de iCloud de los últimos días. Abre el buzón en solo lectura: no marca nada como leído. */
export async function listIcloudMails({ email, password, mailUser: user = mailUser(email) }, { days = 2, max = 40 } = {}) {
  const client = new ImapFlow({ host: IMAP_HOST, port: 993, secure: true, auth: { user, pass: password }, logger: false });
  try {
    await client.connect();
  } catch (err) {
    throw friendly(err, 'el mail');
  }
  try {
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const since = new Date(Date.now() - days * 86400000);
      const uids = (await client.search({ seen: false, since }, { uid: true })) || [];
      const pick = uids.slice(-max);
      if (!pick.length) return [];
      const msgs = [];
      for await (const m of client.fetch(pick, { uid: true, envelope: true, internalDate: true, bodyStructure: true, headers: ['list-unsubscribe'] }, { uid: true })) msgs.push(m);
      const mails = [];
      for (const m of msgs) {
        let snippet = '';
        const part = textPart(m.bodyStructure);
        if (part) {
          try {
            const { content } = await client.download(String(m.uid), part.part, { uid: true, maxBytes: 8192 });
            snippet = makeSnippet(await streamToString(content, 8192), { html: part.html });
          } catch {
            // Sin fragmento: el mail igual se muestra
          }
        }
        mails.push(toMail(m, snippet));
      }
      return mails.sort((a, b) => b.date.localeCompare(a.date));
    } finally {
      lock.release();
    }
  } catch (err) {
    throw friendly(err, 'el mail');
  } finally {
    await client.logout().catch(() => client.close());
  }
}

const DAY_MS = 86400000;
// Hay alguien esperando en la pantalla: si iCloud no responde, se corta y se muestra el resto
const WEEK_TIMEOUTS = { connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 };

/** Función pura: de los mails de una carpeta, los que cayeron entre dos instantes (los `max` más nuevos, por fecha). */
export function pickBetween(msgs, from, to, max) {
  const inside = msgs
    .filter((m) => m.internalDate && new Date(m.internalDate) >= from && new Date(m.internalDate) < to)
    .sort((a, b) => new Date(b.internalDate) - new Date(a.internalDate));
  return { uids: inside.slice(0, max).map((m) => m.uid), limited: inside.length > max };
}

/** Función pura: un mail de IMAP con lo justo para repasar la semana. */
export function toWeekMail(msg, sent) {
  const m = toMail(msg);
  const to = (msg.envelope?.to || []).map((a) => (a.name || a.address || '').trim()).filter(Boolean);
  return { id: m.id, account: m.account, people: sent ? to : [m.fromName], subject: m.subject, date: m.date, link: m.link, newsletter: m.newsletter };
}

async function weekBox(client, path, { from, to, max, sent }) {
  const lock = await client.getMailboxLock(path, { readOnly: true });
  try {
    // IMAP busca por día y sin zona horaria: se pide un día de más de cada lado y se ajusta con la hora exacta
    const found = (await client.search({ since: new Date(from.getTime() - DAY_MS), before: new Date(to.getTime() + 2 * DAY_MS) }, { uid: true })) || [];
    if (!found.length) return { mails: [], limited: false };
    const dates = [];
    for await (const m of client.fetch(found, { uid: true, internalDate: true }, { uid: true })) dates.push(m);
    const { uids, limited } = pickBetween(dates, from, to, max);
    const mails = [];
    if (uids.length) {
      for await (const m of client.fetch(uids, { uid: true, envelope: true, internalDate: true, headers: ['list-unsubscribe'] }, { uid: true })) mails.push(toWeekMail(m, sent));
    }
    return { mails: mails.filter((m) => sent || !m.newsletter).map(({ newsletter, ...m }) => m), limited };
  } finally {
    lock.release();
  }
}

/** Mails enviados y recibidos (inbox, leídos o no) de iCloud entre dos instantes. En solo lectura y sin bajar el cuerpo. */
export async function listIcloudMailsBetween({ email, password, mailUser: user = mailUser(email) }, from, to, { max = 100 } = {}) {
  const client = new ImapFlow({ host: IMAP_HOST, port: 993, secure: true, auth: { user, pass: password }, logger: false, ...WEEK_TIMEOUTS });
  client.on('error', () => {}); // un corte sin nadie esperando no tiene que tirar el servidor: la lectura en curso ya falla sola
  try {
    await client.connect();
  } catch (err) {
    throw friendly(err, 'el mail');
  }
  try {
    // La carpeta se busca por su uso y no por su nombre, que cambia según el idioma
    const sentBox = (await client.list()).find((b) => b.specialUse === '\\Sent');
    if (!sentBox) throw new Error('no encontré la carpeta Enviados');
    const sent = await weekBox(client, sentBox.path, { from, to, max, sent: true });
    const received = await weekBox(client, 'INBOX', { from, to, max, sent: false });
    return { sent: sent.mails, received: received.mails, limited: sent.limited || received.limited };
  } catch (err) {
    throw friendly(err, 'el mail');
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/* ---------- Cumpleaños (desde Contactos) ---------- */

const APPLE_NO_YEAR = '1604';
const unfold = (vcard) => vcard.replace(/\r?\n[ \t]/g, '');
const unescapeV = (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

/** Solo nombre y fecha de nacimiento de un vCard (el resto se ignora). year es null si no se sabe (Apple usa 1604 para "sin año"). */
export function birthdayFromVCard(vcard) {
  const text = unfold(vcard || '');
  const bday = text.match(/^(?:[\w-]+\.)?BDAY([^:\r\n]*):([^\r\n]+)/im);
  if (!bday) return null;
  const date = bday[2].trim().match(/^(\d{4}|--)-?(\d{2})-?(\d{2})/);
  if (!date) return null;
  // Apple guarda los cumples sin año como 1604, a veces sin la marca X-APPLE-OMIT-YEAR
  const omitYear = /X-APPLE-OMIT-YEAR/i.test(bday[1]) || date[1] === APPLE_NO_YEAR;
  const year = date[1] === '--' || omitYear ? null : Number(date[1]);
  const fn = text.match(/^(?:[\w-]+\.)?FN[^:\r\n]*:([^\r\n]*)/im);
  const name = unescapeV(fn?.[1] || '');
  if (!name) return null;
  const uid = text.match(/^UID[^:\r\n]*:([^\r\n]+)/im)?.[1].trim() || name;
  return { uid, name, year, month: Number(date[2]), day: Number(date[3]) };
}

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Eventos de todo el día "Cumple de …" entre dos instantes, a partir de los vCards. */
export const birthdaysFromVCards = (vcards, range) => birthdayEvents(vcards.map(birthdayFromVCard).filter(Boolean), range);

/** Eventos de todo el día "Cumple de …" entre dos instantes, a partir de { uid, name, month, day, year }. */
function birthdayEvents(people, { timeMin, timeMax }) {
  const out = [];
  const last = localDate(new Date(timeMax.getTime() - 1));
  for (let ymd = localDate(timeMin); ymd <= last; ymd = addDays(ymd, 1)) {
    const [y, m, d] = ymd.split('-').map(Number);
    for (const p of people) {
      // Los del 29 de febrero se muestran el 28 en los años que no son bisiestos
      const hit = (p.month === m && p.day === d) || (p.month === 2 && p.day === 29 && m === 2 && d === 28 && !isLeap(y));
      if (!hit) continue;
      const age = p.year && p.year <= y ? y - p.year : null;
      out.push({
        id: `icloud-bday:${p.uid}:${ymd}`,
        source: 'icloud',
        calendar: 'Cumpleaños',
        title: age ? `Cumple de ${p.name} (${age})` : `Cumple de ${p.name}`,
        location: '',
        start: ymd,
        end: addDays(ymd, 1),
        allDay: true,
        link: CONTACTS_LINK,
        video: null,
      });
    }
  }
  return out;
}

// Pide solo los contactos que tienen cumpleaños y, de ellos, solo UID, nombre y fecha.
// iCloud igual puede mandar la tarjeta entera: todo lo demás se descarta acá mismo (no se guarda ni se loguea).
const BIRTHDAY_QUERY = `<?xml version="1.0" encoding="utf-8"?>
<C:addressbook-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">
  <D:prop><C:address-data><C:prop name="UID"/><C:prop name="FN"/><C:prop name="BDAY"/></C:address-data></D:prop>
  <C:filter><C:prop-filter name="BDAY"/></C:filter>
</C:addressbook-query>`;

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : XML_ENTITIES[e] ?? m));

/** Del XML de CardDAV, solo nombre y fecha de cada contacto con cumpleaños. */
export function birthdaysFromReport(xml) {
  const cards = decodeXml(xml).match(/BEGIN:VCARD[\s\S]*?END:VCARD/g) || [];
  return cards.map(birthdayFromVCard).filter(Boolean);
}

/** Cumpleaños de los contactos de iCloud (CardDAV, solo lectura) entre dos instantes. */
export async function listIcloudBirthdays({ email, password }, timeMin, timeMax) {
  const client = await createDAVClient({ serverUrl: CARDDAV_URL, credentials: { username: email, password }, authMethod: 'Basic', defaultAccountType: 'carddav' });
  const books = await client.fetchAddressBooks();
  const authorization = `Basic ${Buffer.from(`${email}:${password}`).toString('base64')}`;
  const people = (await Promise.all(books.map(async (book) => {
    const res = await fetch(book.url, { method: 'REPORT', headers: { authorization, depth: '1', 'content-type': 'application/xml; charset=utf-8' }, body: BIRTHDAY_QUERY });
    if (!res.ok && res.status !== 207) throw new Error(`CardDAV respondió ${res.status}`);
    return birthdaysFromReport(await res.text());
  }))).flat();
  return birthdayEvents(people, { timeMin, timeMax });
}
