// Resumen de la mañana por Telegram con un bot propio (API oficial y gratis).
// El token del bot va en TELEGRAM_BOT_TOKEN. Cada usuario vincula su chat mandándole /start <código> al bot.
import { randomBytes } from 'node:crypto';
import { longDate, dayName, addDays, localDate } from './time.js';
import { SOURCES } from './news.js';

export const INCLUDE = ['agenda', 'urgent', 'later', 'birthdays', 'news'];
export const DAYS = ['all', 'weekdays'];
export const MAX_LENGTH = 3500; // Telegram acepta hasta 4096
export const LINK_MINUTES = 15;
const MAX_ITEMS = 6;

export const DEFAULT_CONFIG = { enabled: false, chatId: null, chatName: '', linkCode: null, linkExpires: null, days: 'all', include: [...INCLUDE], weekly: true, lastSend: null };

const isBirthday = (e) => e.allDay && /^cumple/i.test(e.title || '');

/** Escapa el texto para el modo HTML de Telegram. */
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const b = (s) => `<b>${s}</b>`;

/** Lista con tope: muestra hasta MAX_ITEMS y agrega "y N más". */
function list(items, line) {
  const out = items.slice(0, MAX_ITEMS).map(line);
  if (items.length > MAX_ITEMS) out.push(`  y ${items.length - MAX_ITEMS} más`);
  return out;
}

const MAX_SENT = 300;
const MAX_DUES = 50;

/** Identifica una novedad para no mandarla dos veces (las de Claude Code comparten link, así que va el título). */
export const newsKey = (n) => `${n.source || 'claude_api'}|${n.title}`;

/** Novedades para el mensaje de la mañana: fechadas ayer u hoy y que todavía no se mandaron. */
export function freshNews(news, { today, sent = [] }) {
  const from = addDays(today, -1);
  const done = new Set(sent);
  return news.filter((n) => n.date >= from && !done.has(newsKey(n)));
}

/** Suma claves a la lista de lo ya mandado (las más nuevas primero, con tope). */
export function rememberSent(sent = [], keys = []) {
  return [...new Set([...keys, ...(sent || [])])].slice(0, MAX_SENT);
}

/** "10/12" → "2026-12-10" (año de hoy; si quedaría a más de medio año atrás, el que viene). */
export function dueDate(ddmm, today) {
  const m = String(ddmm || '').match(/^(\d{2})\/(\d{2})$/);
  if (!m) return null;
  let ymd = `${today.slice(0, 4)}-${m[2]}-${m[1]}`;
  if (ymd < addDays(today, -180)) ymd = `${Number(today.slice(0, 4)) + 1}-${m[2]}-${m[1]}`;
  return ymd;
}

/**
 * Lo que va en el mensaje de la mañana y lo que hay que recordar para el próximo:
 * - mails y novedades: solo de ayer u hoy y que no se mandaron antes;
 * - vencimientos: los nuevos y los guardados, todos los días hasta que vencen (salvo mail hecho o pospuesto).
 * Función pura: `hidden` son los ids de mails hechos o pospuestos.
 */
export function prepareMorning(view, config, { today, hidden = new Set() }) {
  const from = addDays(today, -1);
  const sentMails = new Set(config.sentMails || []);
  const mails = (view.mails || []).filter((m) => (!m.date || localDate(new Date(m.date)) >= from) && !sentMails.has(m.id));
  const freshIds = new Set(mails.map((m) => m.id));

  const dues = [];
  for (const d of [...(view.dues || []), ...(config.dues || [])]) {
    if (hidden.has(d.mailId) || dues.some((x) => x.mailId === d.mailId)) continue;
    const date = d.dueDate || dueDate(d.due, today);
    // Sin fecha de vencimiento, solo la mañana siguiente a que llega el mail
    if (date ? date >= today : freshIds.has(d.mailId)) dues.push({ ...d, dueDate: date });
  }

  const news = freshNews(view.news || [], { today, sent: config.sentNews });
  return {
    view: { ...view, mails, dues, news },
    memory: {
      sentMails: rememberSent(config.sentMails, mails.map((m) => m.id)),
      sentNews: config.include?.includes('news') ? rememberSent(config.sentNews, news.map(newsKey)) : config.sentNews || [],
      dues: dues.filter((d) => d.dueDate).slice(0, MAX_DUES).map(({ mailId, concept, amount, due, dueDate: dd }) => ({ mailId, concept, amount, due, dueDate: dd })),
    },
  };
}

/** Hasta 4 novedades: primero la más nueva de cada fuente, después las que sigan. */
export function pickNews(news, max = 4) {
  const firsts = Object.keys(SOURCES).map((k) => news.find((n) => n.source === k)).filter(Boolean);
  const rest = news.filter((n) => !firsts.includes(n));
  return [...firsts, ...rest].slice(0, max).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

// "Anthropic: título" (las de Claude Code ya empiezan con "Claude Code 2.1.x")
function newsLine(n) {
  const label = SOURCES[n.source] || 'API de Claude';
  return n.title.startsWith(label) ? n.title : `${label}: ${n.title}`;
}

/** Fecha del título: "VIERNES 11 de Diciembre". */
export function titleDate(ymd) {
  const [weekday, day, de, month] = longDate(ymd).split(' ');
  return `${weekday.toUpperCase()} ${day} ${de} ${month.charAt(0).toUpperCase()}${month.slice(1)}`;
}

/** Arma el texto del resumen (HTML de Telegram: solo <b>). Función pura. */
export function formatMorningMessage(digest, { include = INCLUDE } = {}) {
  const has = (k) => include.includes(k);
  const parts = [b(titleDate(digest.day))];

  const events = digest.today?.events || [];
  if (has('agenda')) {
    const agenda = events.filter((e) => !isBirthday(e));
    const lines = agenda.length
      ? list(agenda, (e) => `• ${e.allDay ? 'Todo el día' : e.startTime} ${esc(e.title)}${e.conflicts?.length ? ' ⚠️ se superpone' : ''}`)
      : ['Sin eventos.'];
    parts.push([`📅 ${b('Agenda')}`, ...lines].join('\n'));
  }

  const birthdays = events.filter(isBirthday);
  if (has('birthdays') && birthdays.length) parts.push([`🎂 ${b('Cumpleaños')}`, ...list(birthdays, (e) => `• ${esc(e.title.replace(/^cumple de /i, ''))}`)].join('\n'));

  const mails = digest.mails || [];
  if (has('urgent')) {
    const urgent = mails.filter((m) => m.group === 'urgent');
    const dues = digest.dues || [];
    if (urgent.length) parts.push([`🔴 ${b(`Mails urgentes (${urgent.length})`)}`, ...list(urgent, (m) => `• ${m.label ? `[${esc(m.label.name)}] ` : ''}${esc(m.fromName)}: ${esc(m.subject)}`)].join('\n'));
    if (dues.length) parts.push([`💳 ${b('Vencimientos')}`, ...list(dues, (d) => `• ${esc(d.concept)} · ${esc(d.amount)}${d.due ? ` · vence ${esc(d.due)}` : ''}`)].join('\n'));
  }
  if (has('later')) {
    const later = mails.filter((m) => m.group === 'later').length;
    if (later) parts.push(`📥 ${later} ${later === 1 ? 'mail' : 'mails'} para leer después.`);
  }

  if (has('news')) {
    const all = digest.news || [];
    const news = pickNews(all);
    const more = all.length - news.length;
    if (news.length) parts.push([`🗞️ ${b('Novedades')}`, ...news.map((n) => `• ${esc(newsLine(n))}`), ...(more ? [`  y ${more} más en el dashboard`] : [])].join('\n'));
  }

  return truncate(parts.join('\n\n'));
}

// Corta en un salto de línea: las etiquetas <b> nunca abarcan más de una línea, así que quedan cerradas.
function truncate(text) {
  if (text.length <= MAX_LENGTH) return text;
  const cut = text.slice(0, MAX_LENGTH - 30);
  return `${cut.slice(0, cut.lastIndexOf('\n'))}\n…\nSeguí en el dashboard.`;
}

const DAY_SHORT = { lunes: 'Lun', martes: 'Mar', miércoles: 'Mié', jueves: 'Jue', viernes: 'Vie', sábado: 'Sáb', domingo: 'Dom' };
const dayLabel = (ymd) => `${DAY_SHORT[dayName(ymd)]} ${Number(ymd.slice(8))}`;

/** ¿Los lunes se manda también el resumen de la semana? (las configuraciones viejas no tienen el dato: sí) */
export const wantsWeekly = (config) => config.weekly !== false;
export const isMonday = (ymd) => dayName(ymd) === 'lunes';

/**
 * Resumen de la semana que empieza (de lunes a domingo): agenda por día y cumpleaños. Función pura.
 */
export function formatWeeklyMessage(view) {
  const week = view.week || { start: view.day, days: [] };
  const end = addDays(week.start, 6);
  const [, d1, , m1] = longDate(week.start).split(' ');
  const [, d2, , m2] = longDate(end).split(' ');
  const cap = (m) => m.charAt(0).toUpperCase() + m.slice(1);
  const parts = [b(`SEMANA ${d1}${m1 === m2 ? '' : ` de ${cap(m1)}`}-${d2} de ${cap(m2)}`)];

  const agenda = (week.days || []).map((d) => {
    const evs = d.events.filter((e) => !isBirthday(e));
    const lines = evs.length ? list(evs, (e) => `• ${e.allDay ? 'Todo el día' : e.startTime} ${esc(e.title)}${e.conflicts?.length ? ' ⚠️' : ''}`) : ['• Libre'];
    return [b(dayLabel(d.day)), ...lines].join('\n');
  });
  if (agenda.length) parts.push([`📅 ${b('Agenda')}`, ...agenda].join('\n'));

  const birthdays = (week.days || []).flatMap((d) => d.events.filter(isBirthday).map((e) => ({ ...e, on: d.day })))
    .filter((e, i, arr) => arr.findIndex((x) => x.id === e.id) === i);
  if (birthdays.length) parts.push([`🎂 ${b('Cumpleaños')}`, ...list(birthdays, (e) => `• ${dayLabel(e.on)} · ${esc(e.title.replace(/^cumple de /i, ''))}`)].join('\n'));

  return truncate(parts.join('\n\n'));
}

/**
 * Aviso para el admin cuando la tarea diaria falla con algún usuario. Función pura.
 * results: [{ user, ok, error?, telegram? }]. Devuelve null si no hubo problemas.
 */
export function formatCronAlert(results, day) {
  const failed = results.filter((r) => !r.ok);
  const telegram = results.filter((r) => r.ok && r.telegram === 'failed');
  if (!failed.length && !telegram.length) return null;
  const lines = [
    ...failed.map((r) => `• Usuario ${esc(r.user)}: no se armó el resumen${r.error ? ` (${esc(r.error)})` : ''}`),
    ...telegram.map((r) => `• Usuario ${esc(r.user)}: no se mandó el Telegram (ver Notificaciones)`),
  ];
  return truncate([`⚠️ ${b(`Tarea diaria del ${day}`)}`, `Fallaron ${failed.length + telegram.length} de ${results.length} usuarios:`, ...lines].join('\n'));
}

/** Aviso para el admin con las fuentes de novedades caídas o recuperadas (ver trackSourceHealth). Null si no hay nada. */
export function formatSourceAlert({ failing, recovered }) {
  const name = (key) => b(esc(SOURCES[key] || key));
  const lines = [
    ...failing.map((f) => `⚠️ ${name(f.key)} falla desde el ${f.since}${f.error ? `: ${esc(f.error.slice(0, 200))}` : ''}`),
    ...recovered.map((r) => `✅ ${name(r.key)} volvió a andar`),
  ];
  return lines.length ? [b('Fuentes de novedades'), ...lines].join('\n') : null;
}

/** ¿Corresponde mandar hoy? (ymd = día local "aaaa-mm-dd") */
export function shouldSendOn(ymd, days) {
  if (days !== 'weekdays') return true;
  return !['sábado', 'domingo'].includes(dayName(ymd));
}

/** Valida las preferencias que llegan del formulario. El chat solo cambia al vincular o desvincular. */
export function parseConfig(input, current = DEFAULT_CONFIG) {
  const enabled = Boolean(input.enabled);
  if (!DAYS.includes(input.days)) return { error: 'Días inválidos.' };
  if (!Array.isArray(input.include) || input.include.some((k) => !INCLUDE.includes(k))) return { error: 'Contenido inválido.' };
  if (enabled && !current.chatId) return { error: 'Para activarlo primero vinculá Telegram.' };
  return { config: { ...current, enabled, days: input.days, include: input.include, weekly: input.weekly !== false } };
}

/** Lo que cada usuario puede hacer con su propio Telegram; el resto (días, contenido, prueba) es de un admin. */
export const SELF_ACTIONS = ['link', 'check', 'unlink'];
export const canEditTelegram = (role, action) => role === 'admin' || SELF_ACTIONS.includes(action);

/** Lo que ve el navegador: sin el id del chat ni el código. */
export const publicConfig = (c) => ({ enabled: c.enabled, linked: Boolean(c.chatId), chatName: c.chatName || '', days: c.days, include: c.include, weekly: wantsWeekly(c), lastSend: c.lastSend || null });

/** Código para vincular el chat (va en t.me/<bot>?start=<código>). */
export function newLinkCode(now = new Date()) {
  return { linkCode: randomBytes(12).toString('hex'), linkExpires: new Date(now.getTime() + LINK_MINUTES * 60_000).toISOString() };
}

/** Llama a la API de Telegram. Tira error con la descripción de Telegram (nunca con la URL, que lleva el token). */
export async function telegramApi(method, params = {}, { fetchImpl = fetch, token = process.env.TELEGRAM_BOT_TOKEN } = {}) {
  if (!token) throw new Error('Falta configurar el bot de Telegram (TELEGRAM_BOT_TOKEN).');
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`Telegram: ${data?.description || `respondió ${res.status}`}`);
  return data.result;
}

/** Manda el texto al chat vinculado. */
export async function sendTelegram(config, text, opts) {
  if (!config.chatId) throw new Error('Telegram sin vincular');
  await telegramApi('sendMessage', { chat_id: config.chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }, opts);
}

/** Usuario del bot, para armar el link t.me/<bot>. */
export async function getBotUsername(opts) {
  return (await telegramApi('getMe', {}, opts)).username;
}

/** Busca entre los mensajes recientes al bot un "/start <código>" y devuelve el chat. */
export async function findLinkedChat(code, opts) {
  const updates = await telegramApi('getUpdates', { allowed_updates: ['message'] }, opts);
  const match = [...updates].reverse().find((u) => u.message?.text?.trim() === `/start ${code}`);
  if (!match) return null;
  const chat = match.message.chat;
  const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.title || '';
  return { chatId: String(chat.id), chatName: chat.username ? `${name} (@${chat.username})`.trim() : name };
}
