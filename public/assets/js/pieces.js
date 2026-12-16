/* Piezas que comparten Hoy y Semana: chips de cuentas y eventos, avisos, novedades y números. */
import { slot, esc, safeUrl, icon, NEW_TAB, SR_NEW, DAYS_SHORT, ddmm, hhmm, longDate, localYmd, mondayOf } from './core.js';

export const GROUPS = [
  { key: 'urgent', label: 'Urgente', short: 'Urgente', badge: 'badge-bad', hint: 'Respondé hoy', empty: 'Nada urgente por hoy.' },
  { key: 'important', label: 'Importante', short: 'Importante', badge: 'badge-warn', hint: 'Esta semana', empty: 'No quedan mails importantes.' },
  { key: 'later', label: 'Para leer después', short: 'Después', badge: 'badge', hint: 'Sin apuro', empty: 'No hay nada para leer después.' },
];

const CAL_APPS = { google: { cls: 'src-google', name: 'Google Calendar' }, icloud: { cls: 'src-icloud', name: 'iCloud Calendar' } };
// Los cumpleaños de iCloud salen de Contactos: el enlace abre Contactos
const calApp = (e) => (e.source === 'icloud' && e.calendar === 'Cumpleaños' ? { ...CAL_APPS.icloud, name: 'Contactos de iCloud' } : CAL_APPS[e.source] || CAL_APPS.google);
const MAIL_APPS = { gmail: 'Gmail', icloud: 'iCloud Mail' };
// Mails de las cuentas del resumen (los resúmenes viejos traen una sola cuenta de Google)
export const accountsOf = (d) => {
  const a = d.accounts || { google: d.account || null };
  return [a.google, a.icloud].flat().filter(Boolean);
};
const hasAccount = (d) => accountsOf(d).length > 0;

// Etiquetas de las cuentas (los mismos colores que lib/view.js)
export const LABEL_COLORS = { violet: 'Violeta', blue: 'Azul', cyan: 'Celeste', pink: 'Rosa', orange: 'Naranja', gray: 'Gris' };
export const lblClass = (color) => `lbl lbl-${LABEL_COLORS[color] ? color : 'gray'}`;
export const lblChip = (label) => (label?.name ? `<span class="${lblClass(label.color)}">${icon('i-tag')}${esc(label.name)}</span>` : '');

const calChip = (e) => {
  const app = calApp(e);
  return e.link
    ? `<a class="src src-link ${app.cls}" href="${safeUrl(e.link)}"${NEW_TAB} aria-label="Abrir «${esc(e.title)}» en ${app.name} (se abre en otra pestaña)">${esc(e.calendar)}</a>`
    : `<span class="src ${app.cls}">${esc(e.calendar)}</span>`;
};

export const accChip = (m, title) => {
  const app = MAIL_APPS[m.account] || 'Gmail';
  // iCloud Mail no tiene enlaces a un mail puntual: abre el buzón
  const label = m.account === 'icloud' ? `Abrir iCloud Mail para ver «${esc(title)}»` : `Abrir «${esc(title)}» en ${app}`;
  // Con etiqueta, el chip muestra la etiqueta de la cuenta; sin etiqueta, la app
  const text = m.label?.name ? `${icon('i-tag')}${esc(m.label.name)}` : app;
  const cls = m.label?.name ? `${lblClass(m.label.color)} src-link` : 'acc src-link';
  const name = m.label?.name ? `${esc(m.label.name)}: ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label;
  return `<a class="${cls}" href="${safeUrl(m.link)}"${NEW_TAB} aria-label="${name} (se abre en otra pestaña)">${text}</a>`;
};

// Nombre de una fuente del resumen. Las de Google llevan la cuenta: «gmail:ana@gmail.com»
const SOURCE_NAMES = { google_calendar: 'Google Calendar', gmail: 'Gmail', icloud_calendar: 'iCloud Calendar', icloud_mail: 'iCloud Mail', anthropic: 'Release notes de la API', anthropic_news: 'Blog de Anthropic', claude_api: 'Release notes de la API', claude_code: 'Changelog de Claude Code' };
export const sourceName = (key) => {
  const [base, email] = key.split(/:(.*)/s);
  return `${SOURCE_NAMES[base] || base}${email ? ` (${email})` : ''}`;
};
// Estado de las fuentes de una cuenta de Google (claves nuevas con el mail; las viejas, sin)
export const googleKeys = (email, src) => (src[`gmail:${email}`] || src[`google_calendar:${email}`] ? [`google_calendar:${email}`, `gmail:${email}`] : ['google_calendar', 'gmail']);

export function syncStatus(d) {
  const failed = Object.entries(d.sources || {}).filter(([, s]) => !s.ok);
  const at = d.generatedAt ? hhmm(d.generatedAt) : '—';
  if (!failed.length) return `<span class="muted updated">${icon('i-check', 'icon icon-inline')}Actualizado ${esc(at)}</span>`;
  return `<a class="sync-status" href="ajustes.html#cuentas">${icon('i-alert', 'icon icon-inline')}Actualizado ${esc(at)} · ${esc(failed.map(([k]) => sourceName(k)).join(', '))} con problemas</a>`;
}

export function notices(d) {
  const out = [];
  if (!hasAccount(d)) {
    out.push(`<div class="banner banner-warn" role="status">${icon('i-alert')}<p><strong>Conectá Google o iCloud</strong> para ver tu agenda y tus mails. <a href="ajustes.html#fuentes">Ir a Ajustes</a></p></div>`);
  }
  if (d.stale) {
    out.push(`<div class="banner" role="status">${icon('i-info')}<p>Este resumen es del ${esc(longDate(d.day))}. <button class="btn-link" type="button" data-refresh>Actualizar ahora</button></p></div>`);
  }
  return out.join('');
}

// Sin resumen todavía: aviso y sin esqueletos de carga
export function renderEmpty() {
  const msg = `<div class="banner banner-warn" role="status">${icon('i-alert')}<p><strong>Todavía no hay un resumen.</strong> Conectá Google o iCloud en <a href="ajustes.html#cuentas">Ajustes</a> o tocá <button class="btn-link" type="button" data-refresh>Actualizar ahora</button>.</p></div>`;
  slot('notice').innerHTML = msg;
  document.querySelectorAll('.skeleton').forEach((s) => s.remove());
}

// Fuentes de novedades (las mismas claves que lib/news.js)
const NEWS_SOURCES = { anthropic_news: 'Anthropic', claude_api: 'API de Claude', claude_code: 'Claude Code' };

const newsItem = (n) => `
  <li>
    <p class="hs-news-meta"><span class="badge badge-brand">${esc(NEWS_SOURCES[n.source] || 'API de Claude')}</span>${n.category && n.source !== 'claude_code' ? `<span>${esc(n.category)}</span>` : ''}<time datetime="${esc(n.date)}">${esc(ddmm(n.date))}</time></p>
    <a href="${safeUrl(n.url)}"${NEW_TAB}>${esc(n.title)}${SR_NEW}</a>
  </li>`;

// Tarjeta de novedades: oculta si el usuario las tiene apagadas.
export function renderNews(d, limit) {
  const prefs = d.newsPrefs || { enabled: true, maxDays: 5 };
  slot('news-card').hidden = !prefs.enabled;
  if (!prefs.enabled) return;
  slot('news-note').textContent = `Últimos ${prefs.maxDays} días`;
  const items = d.news.slice(0, limit);
  slot('news').innerHTML = items.length ? items.map(newsItem).join('') : `<li class="hs-empty">No hay novedades en los últimos ${prefs.maxDays} días.</li>`;
}

// Números de la página: una sola fila de cuatro
export const stat = ({ href, value, label, bad = false }) => `<li><a class="${bad ? 'hs-stat-bad' : ''}" href="${href}"><span class="hs-stat-value">${value}</span><span class="hs-stat-label">${esc(label)}</span></a></li>`;

// Cuándo llegó un mail: hoy solo la hora; otro día de esta semana «Jue 18:40»; antes «04/12 06:58»
function mailWhen(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  const day = localYmd(dt);
  const today = localYmd(new Date());
  const hm = hhmm(iso);
  if (day === today) return hm;
  if (day < today && day >= mondayOf(today)) return `${DAYS_SHORT[dt.getDay()]} ${hm}`;
  return `${ddmm(day)} ${hm}`;
}
export const mailTime = (m) => (m.date ? `<time class="hs-mail-time" datetime="${esc(m.date)}">${esc(mailWhen(m.date))}</time>` : '');

// Eventos: la etiqueta de la cuenta (los cumpleaños llevan «Cumpleaños»)
const isBirthday = (e) => e.source === 'icloud' && e.calendar === 'Cumpleaños';
export const toneOf = (e) => (isBirthday(e) ? 'bday' : LABEL_COLORS[e.label?.color] ? e.label.color : 'gray');
export function evChip(e) {
  const bday = isBirthday(e);
  if (!bday && !e.label?.name) return calChip(e);
  const name = bday ? 'Cumpleaños' : e.label.name;
  const cls = bday ? 'lbl lbl-bday' : lblClass(e.label.color);
  const inner = `${icon(bday ? 'i-gift' : 'i-tag')}${esc(name)}`;
  return e.link
    ? `<a class="${cls} src-link" href="${safeUrl(e.link)}"${NEW_TAB} aria-label="${esc(name)}: abrir «${esc(e.title)}» en ${calApp(e).name} (se abre en otra pestaña)">${inner}</a>`
    : `<span class="${cls}">${inner}</span>`;
}

// Filtro por etiqueta (pills de ui.js). Solo aparece si hay más de una etiqueta.
export function renderLabelPills(box, items) {
  const labels = [...new Set(items.filter((x) => x.label?.name).map((x) => x.label.name))];
  box.hidden = labels.length < 2;
  box.innerHTML = labels.length < 2 ? '' : [`<button class="pill" type="button" aria-pressed="true" data-filter="all">Todas</button>`,
    ...labels.map((l) => `<button class="pill" type="button" aria-pressed="false" data-filter="${esc(l)}">${esc(l)}</button>`)].join('');
}
