// Fechas en la zona horaria del usuario (por defecto, Buenos Aires).
export const TZ = process.env.APP_TIMEZONE || 'America/Argentina/Buenos_Aires';

const parts = (date, opts) =>
  Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, ...opts }).formatToParts(date).map((p) => [p.type, p.value]));

/** Fecha local "aaaa-mm-dd" de un instante. */
export function localDate(date = new Date()) {
  const p = parts(date, { year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${p.year}-${p.month}-${p.day}`;
}

/** Hora local "hh:mm" de un instante. */
export function localTime(date) {
  const p = parts(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${p.hour}:${p.minute}`;
}

/** Diferencia en minutos entre la zona y UTC para un instante (ej. -180 en Buenos Aires). */
function offsetMinutes(date, timeZone = TZ) {
  const p = parts(date, { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** Instante en que empieza el día local "aaaa-mm-dd". */
export function startOfLocalDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d));
  return new Date(guess.getTime() - offsetMinutes(guess) * 60000);
}

/** Instante de una fecha y hora "de reloj" en una zona horaria (por defecto, la del usuario). */
export function zonedInstant({ year, month, day, hour = 0, minute = 0, second = 0 }, timeZone = TZ) {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  let t = wall - offsetMinutes(new Date(wall), timeZone) * 60000;
  t = wall - offsetMinutes(new Date(t), timeZone) * 60000; // segunda pasada por si cae en un cambio de horario
  return new Date(t);
}

/** ¿Es una zona horaria que entiende el sistema? */
export function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return Boolean(timeZone);
  } catch {
    return false;
  }
}

/** Suma días a una fecha "aaaa-mm-dd". */
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha "aaaa-mm-dd". */
export function mondayOf(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "martes 8 de diciembre" para una fecha "aaaa-mm-dd". */
export function longDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[dow]} ${d} de ${MONTHS[m - 1]}`;
}

export const monthName = (m) => MONTHS[m - 1];
export const dayName = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
