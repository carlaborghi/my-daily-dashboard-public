// Datos de ejemplo para probar la interfaz en local (DEMO=1 npm run dev). No se usan en producción.
import { buildDigest, buildWeek } from '../../lib/digest.js';
import { applyLabels, withDefaultLabels, LABEL_COLORS } from '../../lib/view.js';
import { formatMorningMessage, formatWeeklyMessage, INCLUDE } from '../../lib/telegram.js';
import { localDate, startOfLocalDay, addDays, mondayOf } from '../../lib/time.js';

const at = (ymd, hhmm) => new Date(startOfLocalDay(ymd).getTime() + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60000).toISOString();

export function demoDigest(now = new Date()) {
  const today = localDate(now);
  const mon = mondayOf(today);
  // Cada evento viene de una cuenta: Trabajo → demo@empresa.com, el resto → demo@gmail.com (iCloud → demo@icloud.com)
  const ev = (id, day, s, e, title, calendar, extra = {}) => ({ id, source: 'google', accountEmail: calendar === 'Trabajo' ? 'demo@empresa.com' : extra.source === 'icloud' ? 'demo@icloud.com' : 'demo@gmail.com', calendar, title, location: '', start: at(day, s), end: at(day, e), allDay: false, link: 'https://calendar.google.com/', video: null, ...extra });
  const events = [
    { id: 'bday-1', source: 'icloud', accountEmail: 'demo@icloud.com', calendar: 'Cumpleaños', title: 'Cumple de Sofía Ruiz (34)', location: '', start: today, end: addDays(today, 1), allDay: true, link: 'https://www.icloud.com/contacts/', video: null },
    ev('1', today, '08:30', '09:00', 'Daily del equipo', 'Trabajo', { video: 'https://meet.google.com/' }),
    ev('2', today, '10:00', '11:00', 'Revisión del roadmap Q1', 'Trabajo', { location: 'Meet', video: 'https://meet.google.com/' }),
    ev('3', today, '13:00', '14:00', 'Almuerzo con Vale', 'Personal', { location: 'Palermo' }),
    ev('4', today, '15:30', '16:30', 'Entrevista: diseñadora UX', 'Trabajo', { location: 'Zoom' }),
    ev('5', today, '16:00', '16:45', 'Dentista', 'Personal', { location: 'Av. Santa Fe 2100' }),
    ev('6', today, '22:30', '23:30', 'Yoga', 'Casa', { source: 'icloud', link: 'https://www.icloud.com/calendar/' }),
    ev('7', addDays(mon, 2), '11:00', '12:00', 'Demo con cliente', 'Trabajo'),
    ev('8', addDays(mon, 3), '09:30', '11:00', 'Comité de producto', 'Trabajo'),
    ev('9', addDays(mon, 4), '12:00', '13:00', 'Entrega informe trimestral', 'Trabajo'),
  ];
  const mail = (id, fromName, fromEmail, subject, snippet, extra = {}) => ({ id, account: 'gmail', accountEmail: 'demo@gmail.com', fromName, fromEmail, subject, snippet, date: now.toISOString(), labels: [], newsletter: false, link: 'https://mail.google.com/', ...extra });
  const mails = [
    mail('m1', 'Banco Ejemplo', 'avisos@banco.example', 'Tu tarjeta vence el jueves 10/12', 'Resumen de $84.300. Vence el 10/12, pagá a tiempo para evitar intereses.'),
    mail('m2', 'Martín Gómez', 'martin@empresa.com', 'Necesito tu OK para el presupuesto', 'Antes de la reunión de las 10 necesito que apruebes el presupuesto de diseño.', { accountEmail: 'demo@empresa.com' }),
    mail('m3', 'Sofía Pérez', 'sofia@empresa.com', 'Borrador del informe trimestral', 'Te comparto el borrador, ¿me pasás comentarios para el viernes?', { accountEmail: 'demo@empresa.com', date: new Date(now.getTime() - 26 * 3600000).toISOString() }),
    mail('m4', 'Medium Daily Digest', 'noreply@medium.com', '5 lecturas sobre diseño de agentes', 'Selección semanal de artículos.', { newsletter: true }),
    mail('m6', 'Leo Fernández', 'leo@icloud.com', '¿Vamos el sábado?', 'Armamos un asado el sábado, avisame si venís.', { account: 'icloud', accountEmail: 'demo@icloud.com', link: 'https://www.icloud.com/mail/', date: new Date(now.getTime() - 8 * 86400000).toISOString() }),
    mail('m5', 'Tienda Online', 'promo@tienda.com', '30% off solo por hoy', 'Aprovechá las ofertas.', { labels: ['CATEGORY_PROMOTIONS'] }),
  ];
  const ago = (days) => new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
  const notes = 'https://platform.claude.com/docs/en/release-notes/overview';
  const news = [
    { title: 'Claude Code 2.1.345: Added a way to resume workflows that failed or that you stopped', summary: 'Y 104 cambios más.', category: 'v2.1.345', source: 'claude_code', date: ago(0), url: 'https://code.claude.com/docs/en/changelog' },
    { title: 'We’ve launched async tools on the Messages API.', summary: 'Your application can now answer a slow tool call right away and send the result when it’s ready.', category: 'API', source: 'claude_api', date: ago(1), url: notes },
    { title: 'Updating the alignment and AI R&D risk assessments', summary: 'We’re publishing two updates to our Risk Report.', category: 'Anuncios', source: 'anthropic_news', date: ago(1), url: 'https://www.anthropic.com/news' },
    { title: 'We’ve launched async tools in beta for Claude Managed Agents.', summary: 'The agent can keep working and respond to your messages while its tool calls run.', category: 'Agentes', source: 'claude_api', date: ago(2), url: notes },
    { title: 'We’ve launched the Terraform provider in beta.', summary: 'You can manage Claude Platform resources as code.', category: 'SDK', source: 'claude_api', date: ago(4), url: notes },
  ];
  const rules = [{ kind: 'vip', value: 'Martín Gómez' }];
  const ok = { ok: true, at: now.toISOString() };
  const sources = { 'google_calendar:demo@gmail.com': ok, 'gmail:demo@gmail.com': ok, 'google_calendar:demo@empresa.com': ok, 'gmail:demo@empresa.com': ok, icloud_calendar: ok, icloud_mail: ok, anthropic_news: ok, claude_api: ok, claude_code: ok };
  const d = buildDigest({ now, events, prevWeekEvents: events.slice(0, 5), mails, news, rules, sources });
  const view = applyLabels({ ...d, account: 'demo@gmail.com', accounts: { google: ['demo@gmail.com', 'demo@empresa.com'], icloud: 'demo@icloud.com' } }, demoAccounts());
  return { ...view, newsPrefs: { enabled: true, maxDays: 5 }, stale: false };
}

// Semana anterior de ejemplo (las pares y las impares son distintas, para ver el cambio al usar las flechas)
export function demoWeek({ monday, future }) {
  const odd = new Date(`${monday}T12:00:00Z`).getTime() / (7 * 864e5) % 2 >= 1;
  const EMAILS = { Trabajo: 'demo@empresa.com', Personal: 'demo@gmail.com', iCloud: 'demo@icloud.com' };
  const ev = (d, s, e, title, acc, location = '') => ({ id: `${monday}-${d}-${s}`, source: acc === 'iCloud' ? 'icloud' : 'google', accountEmail: EMAILS[acc], calendar: acc, title, location, start: at(addDays(monday, d), s), end: at(addDays(monday, d), e), allDay: false, link: acc === 'iCloud' ? 'https://www.icloud.com/calendar/' : 'https://calendar.google.com/', video: null });
  const mail = (d, t, people, subject, acc) => ({ id: `${monday}-${d}-${t}`, account: acc === 'iCloud' ? 'icloud' : 'gmail', accountEmail: EMAILS[acc], people, subject, date: at(addDays(monday, d), t), link: acc === 'iCloud' ? 'https://www.icloud.com/mail/' : 'https://mail.google.com/' });
  const ok = { ok: true, at: new Date().toISOString() };
  const data = buildWeek({
    monday,
    future,
    events: [
      ...[0, 1, 2, 3, 4].map((d) => ev(d, '09:00', '09:30', 'Daily del equipo', 'Trabajo', 'Meet')),
      ev(0, '11:00', '12:30', odd ? 'Kickoff: rediseño del sitio' : 'Cierre de mes', 'Trabajo', 'Oficina Palermo'),
      ev(2, '10:00', '12:00', odd ? 'Taller con el cliente' : 'Investigación con usuarios', 'Trabajo'),
      ...(odd ? [ev(2, '16:00', '17:00', 'Planificación del sprint', 'Trabajo'), ev(3, '15:00', '16:00', 'Dentista', 'Personal')] : []),
      ev(1, '18:30', '19:30', 'Yoga', 'iCloud', 'Palermo'),
      ...(future ? [ev(1, '19:00', '20:00', 'Cena con Vale', 'Personal', 'Villa Crespo')] : []), // se pisa con yoga
    ],
    sent: future ? [] : [
      mail(0, '13:05', ['Equipo de diseño', 'Lucía Torres', 'Nicolás Vera'], odd ? 'Resumen del kickoff y próximos pasos' : 'Horas del mes', 'Trabajo'),
      mail(2, '12:50', ['Lucía Torres'], odd ? 'Conclusiones del taller' : 'Hallazgos de las entrevistas', 'Trabajo'),
      mail(2, '19:15', ['Consultorio dental'], 'Confirmo el turno del jueves', 'Personal'),
      ...(odd ? [mail(4, '20:05', ['Julián Ríos'], 'Re: Plan para el sábado', 'iCloud')] : []),
    ],
    received: future ? [] : [
      mail(0, '10:15', ['Lucía Torres'], 'Agenda para el lunes', 'Trabajo'),
      mail(4, '18:50', ['Julián Ríos'], 'Plan para el sábado', 'iCloud'),
    ],
    sources: { 'google_calendar:demo@gmail.com': ok, 'gmail:demo@gmail.com': ok, icloud_calendar: ok, icloud_mail: ok },
  });
  const accounts = demoAccounts();
  return { ...applyLabels(data, accounts), accounts: { google: ['demo@gmail.com', 'demo@empresa.com'], icloud: 'demo@icloud.com' }, labels: accounts.map((a) => ({ name: a.label, color: a.color })) };
}

// Cuentas de ejemplo: dos de Google (una sin etiqueta) y una de iCloud
export const demoAccounts = () => withDefaultLabels([
  { provider: 'google', email: 'demo@gmail.com', label: 'Personal', color: 'violet', connectedAt: new Date().toISOString() },
  { provider: 'google', email: 'demo@empresa.com', label: 'Trabajo', color: 'blue', connectedAt: new Date().toISOString() },
  { provider: 'icloud', email: 'demo@icloud.com', label: null, color: null, connectedAt: new Date().toISOString() },
]);

export const demoSettings = () => ({
  accounts: demoAccounts(),
  labelColors: LABEL_COLORS,
  sources: demoDigest().sources,
  news: { enabled: true, maxDays: 5 },
  newsDays: [3, 5, 7, 10],
  telegram: { enabled: true, linked: true, chatName: 'Demo (@demo)', days: 'all', include: [...INCLUDE], weekly: true, lastSend: { at: new Date().toISOString(), ok: true }, preview: formatMorningMessage(demoDigest()), weeklyPreview: formatWeeklyMessage(demoDigest()) },
});

export const demoRules = () => ({ rules: [{ id: 1, kind: 'vip', value: 'Martín Gómez' }, { id: 2, kind: 'later', value: 'newsletter' }] });

// Usuarios de ejemplo para la pantalla Usuarios (modo demo)
export const demoUsers = () => ({
  users: [
    { id: 1, name: 'Demo', email: 'demo@ejemplo.com', role: 'admin', active: true, mustChangePassword: false, lastLoginAt: new Date().toISOString(), connections: ['google', 'icloud', 'telegram'] },
    { id: 2, name: 'Martín Pérez', email: 'martin@ejemplo.com', role: 'user', active: true, mustChangePassword: false, lastLoginAt: new Date(Date.now() - 864e5).toISOString(), connections: ['google', 'telegram'] },
    { id: 3, name: 'Sofía Gómez', email: 'sofia@ejemplo.com', role: 'user', active: true, mustChangePassword: true, lastLoginAt: null, connections: [] },
    { id: 4, name: 'Lucas Díaz', email: 'lucas@ejemplo.com', role: 'user', active: false, mustChangePassword: false, lastLoginAt: '2026-11-20T14:00:00Z', connections: [] },
  ],
});
