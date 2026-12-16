// Arma el resumen del día y de la semana a partir de los calendarios, los mails y las novedades.
import { mergeNews } from './news.js';
import { localDate, localTime, startOfLocalDay, addDays, mondayOf } from './time.js';
import { classify, findDue } from './priority.js';

/** Agrega datos locales (día, hora) a un evento y lo deja listo para mostrar. */
export function decorateEvent(e) {
  if (e.allDay) {
    return { ...e, day: e.start.slice(0, 10), startTime: null, endTime: null, minutes: 0 };
  }
  const s = new Date(e.start);
  const f = new Date(e.end);
  return { ...e, day: localDate(s), startTime: localTime(s), endTime: localTime(f), minutes: Math.max(0, Math.round((f - s) / 60000)) };
}

/** Marca superposiciones entre eventos con hora del mismo día. */
export function markConflicts(events) {
  const timed = events.filter((e) => !e.allDay);
  for (const e of events) e.conflicts = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i];
      const b = timed[j];
      if (a.day === b.day && new Date(a.start) < new Date(b.end) && new Date(b.start) < new Date(a.end)) {
        a.conflicts.push(b.title);
        b.conflicts.push(a.title);
      }
    }
  }
  return events;
}

const sumHours = (events) => Math.round((events.filter((e) => !e.allDay).reduce((t, e) => t + Math.min(e.minutes, 24 * 60), 0) / 60) * 10) / 10;

/** Los siete días desde un lunes, cada uno con sus eventos (los de varios días completos se repiten en cada día). */
const weekDays = (events, monday) => Array.from({ length: 7 }, (_, i) => {
  const ymd = addDays(monday, i);
  return { day: ymd, events: events.filter((e) => e.day === ymd || (e.allDay && e.day <= ymd && e.end.slice(0, 10) > ymd)) };
});

/** Función pura: arma el resumen con los datos ya traídos. */
export function buildDigest({ now = new Date(), events = [], prevWeekEvents = [], prevWeekStats = null, mails = [], news = [], rules = [], sources = {} }) {
  const today = localDate(now);
  const monday = mondayOf(today);
  const evs = markConflicts(events.map(decorateEvent));
  const prev = prevWeekEvents.map(decorateEvent);

  const days = weekDays(evs, monday);
  const weekEvents = days.flatMap((d) => d.events).filter((e, i, arr) => arr.findIndex((x) => x.id === e.id) === i);
  const conflicts = weekEvents.filter((e) => e.conflicts.length).length / 2;

  const classified = mails.map((m) => ({ ...m, ...classify(m, rules) }));
  const dues = mails.map(findDue).filter(Boolean);

  return {
    day: today,
    generatedAt: now.toISOString(),
    sources,
    today: { events: days.find((d) => d.day === today)?.events || [] },
    week: {
      start: monday,
      days,
      stats: {
        events: weekEvents.length,
        hours: sumHours(weekEvents),
        conflicts: Math.ceil(conflicts),
        prev: prevWeekStats || { events: prev.length, hours: sumHours(prev) },
      },
    },
    mails: classified,
    dues,
    news,
  };
}

/**
 * Totales de la semana anterior sacados de un resumen guardado de esa semana (el último que haya).
 * Devuelve null si no sirve (no existe o es de otra semana): entonces se le piden los eventos a Google.
 */
export function prevWeekStatsFrom(saved, monday) {
  const stats = saved?.week?.stats;
  if (saved?.week?.start !== addDays(monday, -7) || typeof stats?.events !== 'number' || typeof stats?.hours !== 'number') return null;
  return { events: stats.events, hours: stats.hours };
}

/** Saca eventos repetidos (mismo origen, id e inicio), por ejemplo de dos cuentas de Google con el mismo evento. */
export function uniqueEvents(events) {
  const seen = new Set();
  return events.filter((e) => {
    const key = `${e.source}|${e.id}|${e.start}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Corre la lectura de una fuente y anota en `sources` cómo le fue: si falla, devuelve `fallback` y las demás siguen. */
const sourceRunner = (sources) => async (key, fn, fallback) => {
  try {
    const value = await fn();
    sources[key] = { ok: true, at: new Date().toISOString() };
    return value;
  } catch (err) {
    sources[key] = { ok: false, at: new Date().toISOString(), error: String(err.message || err) };
    return fallback;
  }
};

/**
 * Trae todo de las fuentes y arma el resumen. Si una fuente falla, sigue con las demás.
 * @param accounts [{ calendarKey, mailKey, client: { listEvents, listMails } | null, error }]
 *   Si client es null, las fuentes de esa cuenta quedan con el error indicado.
 */
export async function collectDigest({ accounts = [], newsFetchers = {}, rules, now = new Date(), prevWeekStats = null }) {
  const today = localDate(now);
  const monday = mondayOf(today);
  const sources = {};
  const run = sourceRunner(sources);

  const fromAccount = async ({ calendarKey, mailKey, client, error }) => {
    if (!client) {
      sources[calendarKey] = { ok: false, at: null, error };
      sources[mailKey] = { ok: false, at: null, error };
      return { events: [], prevWeekEvents: [], mails: [] };
    }
    const events = await run(calendarKey, () => client.listEvents(startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))), []);
    // La semana anterior solo se pide a Google si no está en un resumen guardado
    const prevWeekEvents = !prevWeekStats && sources[calendarKey]?.ok
      ? await client.listEvents(startOfLocalDay(addDays(monday, -7)), startOfLocalDay(monday)).catch(() => [])
      : [];
    const mails = await run(mailKey, () => client.listMails(), []);
    return { events, prevWeekEvents, mails };
  };

  // Cada fuente de novedades tiene su propio estado: si una falla, las otras se muestran igual
  const [results, newsLists] = await Promise.all([
    Promise.all(accounts.map(fromAccount)),
    Promise.all(Object.entries(newsFetchers).map(([key, fn]) => run(key, () => fn(now), []))),
  ]);
  const news = mergeNews(newsLists);
  // Una invitación que llega a dos cuentas conectadas aparece una sola vez
  const events = uniqueEvents(results.flatMap((r) => r.events)).sort((a, b) => a.start.localeCompare(b.start));
  const prevWeekEvents = results.flatMap((r) => r.prevWeekEvents);
  const mails = results.flatMap((r) => r.mails).sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  return buildDigest({ now, events, prevWeekEvents, prevWeekStats, mails, news, rules, sources });
}

/* ---------- Semanas anteriores y futuras ---------- */

// Hasta cuántas semanas atrás y adelante se puede ir (las mismas que usa public/assets/js/pages/semana.js)
export const MAX_WEEKS_BACK = 12;
export const MAX_WEEKS_AHEAD = 12;

/** Valida el lunes que pide la pantalla: cualquier semana menos la actual, dentro de los máximos. Devuelve { monday, future } o null. */
export function parseWeek(value, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || mondayOf(value) !== value) return null;
  const current = mondayOf(today);
  if (value === current || value < addDays(current, -7 * MAX_WEEKS_BACK) || value > addDays(current, 7 * MAX_WEEKS_AHEAD)) return null;
  return { monday: value, future: value > current };
}

/** Función pura: una semana anterior o futura lista para mostrar. En las futuras se marcan las superposiciones. Los mails llevan su día y hora locales, del más nuevo al más viejo. */
export function buildWeek({ monday, future = false, events = [], sent = [], received = [], limited = false, sources = {} }) {
  const sorted = uniqueEvents(events).sort((a, b) => a.start.localeCompare(b.start)).map(decorateEvent);
  if (future) markConflicts(sorted);
  const withDay = (mails) => [...mails]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((m) => ({ ...m, day: localDate(new Date(m.date)), time: localTime(new Date(m.date)) }));
  return { week: { start: monday, days: weekDays(sorted, monday) }, sent: withDay(sent), received: withDay(received), limited, sources };
}

/** Trae una semana anterior o futura de todas las cuentas, en el momento (no se guarda). En las futuras no hay mails: solo se piden los calendarios. Si una fuente falla, las demás siguen. */
export async function collectWeek({ accounts = [], monday, future = false }) {
  const sources = {};
  const run = sourceRunner(sources);
  const from = startOfLocalDay(monday);
  const to = startOfLocalDay(addDays(monday, 7));
  const none = { sent: [], received: [], limited: false };
  const results = await Promise.all(accounts.map(async ({ calendarKey, mailKey, client, error }) => {
    if (!client) {
      sources[calendarKey] = { ok: false, at: null, error };
      if (!future) sources[mailKey] = { ok: false, at: null, error };
      return { events: [], ...none };
    }
    const [events, mails] = await Promise.all([
      run(calendarKey, () => client.listEvents(from, to), []),
      future ? none : run(mailKey, () => client.listMailsBetween(from, to), none),
    ]);
    return { events, ...mails };
  }));
  return buildWeek({
    monday,
    future,
    events: results.flatMap((r) => r.events),
    sent: results.flatMap((r) => r.sent),
    received: results.flatMap((r) => r.received),
    limited: results.some((r) => r.limited),
    sources,
  });
}
