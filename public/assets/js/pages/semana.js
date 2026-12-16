/* Semana: carrusel de días, mails que esperan respuesta, vencimientos y novedades.
   Con las flechas se va a otras semanas (?semana=<lunes>), pedidas en el momento: las anteriores con días y mails enviados y recibidos; las futuras, solo con días. */
import { $, slot, esc, safeUrl, icon, NEW_TAB, SR_NEW, api, DAYS, DAYS_SHORT, MONTHS, ymdParts, dow, num, plural, cap, localYmd, mondayOf, addDays } from '../core.js';
import { GROUPS, accChip, sourceName, accountsOf, syncStatus, notices, renderEmpty, renderNews, stat, mailTime, toneOf, evChip, renderLabelPills } from '../pieces.js';
import { rerender } from '../session.js';
import { searchWords, matchesWords, splitMatches } from '../search.js';

function calendarTemplateUrl(due, year) {
  const p = new URLSearchParams({ action: 'TEMPLATE', text: `Vence: ${due.concept}`, details: `${due.amount} · ${due.from}` });
  if (due.due) {
    const [d, m] = due.due.split('/');
    const ymd = `${year}${m}${d}`;
    p.set('dates', `${ymd}/${ymd}`);
  }
  return `https://calendar.google.com/calendar/render?${p}`;
}

const LOADS = (n) => (n === 0 ? 'Libre' : n <= 2 ? 'Liviano' : n <= 5 ? 'Normal' : 'Cargado');
let carouselBound = false;

// Hasta cuántas semanas atrás y adelante se puede ir (las mismas que lib/digest.js)
const MAX_WEEKS_BACK = 12;
const MAX_WEEKS_AHEAD = 12;
const WEEK_MS = 7 * 864e5;
const currentMonday = () => mondayOf(localYmd(new Date()));
// Semanas de distancia con la actual: negativo es anterior; positivo, futura
const weekOffset = (monday) => Math.round((Date.parse(monday) - Date.parse(currentMonday())) / WEEK_MS);

const cache = new Map(); // otras semanas ya vistas, mientras la página esté abierta
let keepCache = false; // al volver a la semana actual con las flechas no se olvidan las vistas
let label = 'all'; // cuenta elegida en el filtro
let shown = null; // datos de la semana en pantalla, o null mientras carga
let paint = null; // cómo se pinta: renderCurrent, renderPast o renderNext
let words = []; // palabras del buscador
let box = 'sent'; // enviados o recibidos
let turn = 0; // si se cambia de semana mientras otra carga, la respuesta vieja se descarta

// Lunes de la semana anterior o futura que pide la URL, o null si es la actual (o no es válida)
function askedWeek() {
  const v = new URLSearchParams(location.search).get('semana') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)) || mondayOf(v) !== v) return null;
  const offset = weekOffset(v);
  return offset !== 0 && offset >= -MAX_WEEKS_BACK && offset <= MAX_WEEKS_AHEAD ? v : null;
}

const showView = (view) => document.querySelectorAll('[data-view]').forEach((el) => {
  el.hidden = !(el.dataset.view === view || (el.dataset.view === 'all' && view !== 'loading'));
});

function weekTitle(monday) {
  const [, m1, d1] = ymdParts(monday);
  const [, m2, d2] = ymdParts(addDays(monday, 6));
  return m1 === m2 ? `${d1} al ${d2} de ${MONTHS[m2 - 1]}` : `${d1} de ${MONTHS[m1 - 1]} al ${d2} de ${MONTHS[m2 - 1]}`;
}

function eyebrowText(offset) {
  if (offset === 0) return 'Semana';
  if (offset < 0) return offset === -1 ? 'Semana pasada' : `Hace ${-offset} semanas`;
  return offset === 1 ? 'Semana que viene' : `En ${offset} semanas`;
}

function paintHead(monday) {
  const offset = weekOffset(monday);
  slot('eyebrow').textContent = eyebrowText(offset);
  slot('title').textContent = weekTitle(monday);
  $('[data-week-go="prev"]').disabled = offset <= -MAX_WEEKS_BACK;
  $('[data-week-go="next"]').disabled = offset >= MAX_WEEKS_AHEAD;
  $('[data-week-go="now"]').hidden = offset === 0;
}

// La usan la carga inicial y «Actualizar»: vuelve a pedir todo
export async function render() {
  bindWeeks();
  if (!keepCache) cache.clear();
  keepCache = false;
  const monday = askedWeek();
  if (monday) return showOther(monday);
  return showCurrent();
}

async function showCurrent() {
  const mine = ++turn;
  shown = null;
  slot('find').hidden = false;
  paintHead(currentMonday());
  slot('week-filter').hidden = true;
  const d = await api('/api/today').catch((err) => {
    slot('loading').innerHTML = '';
    throw err;
  });
  if (mine !== turn) return;
  if (d.empty) {
    showView('now');
    slot('find').hidden = true; // todavía no hay nada para buscar
    return renderEmpty();
  }
  shown = d;
  paint = renderCurrent;
  repaint();
}

// Vuelve a pintar la semana que ya está cargada (al buscar o cambiar de filtro no se pide nada)
function repaint() {
  if (!shown) return;
  const query = $('#week-search').value.trim();
  words = searchWords(query);
  $('.wk-search [data-search-clear]').hidden = !query;
  paint(shown, query);
}

// Cada superposición está marcada en los dos eventos
const countConflicts = (events) => Math.ceil(events.filter((e) => e.conflicts?.length).length / 2);
// Un evento de varios días completos está en cada día: se cuenta una sola vez
const uniqueEvents = (days) => [...new Map(days.flatMap((day) => day.events).map((e) => [`${e.id}|${e.start}`, e])).values()];
const hoursOf = (events) => events.reduce((t, e) => t + Math.min(e.minutes, 24 * 60), 0) / 60;
const eventMatches = (e) => matchesWords(words, e.title, e.location);
const highlight = (value) => splitMatches(value, words).map((x) => (x.hit ? `<mark>${esc(x.text)}</mark>` : esc(x.text))).join('');

// Solo si cambió: así un lector de pantalla no repite el aviso con cada letra
let lastNotice = null;
function setNotice(html) {
  if (html === lastNotice && slot('notice').innerHTML) return;
  lastNotice = html;
  slot('notice').innerHTML = html;
}

// Si la búsqueda no encontró nada, en lugar de los resultados va la ayuda
function showResults(view, found) {
  showView(view);
  const none = words.length > 0 && !found;
  slot('no-results').hidden = !none;
  slot('no-results-mails').hidden = view === 'next'; // en las futuras no hay mails
  if (none) document.querySelectorAll('[data-results]').forEach((el) => { el.hidden = true; });
  return !none;
}

function renderCurrent(d, query) {
  const searching = words.length > 0;
  const w = { ...d.week, days: d.week.days.map((day) => ({ ...day, events: day.events.filter(eventMatches) })) };
  const events = uniqueEvents(w.days);
  const dues = d.dues.filter((x) => matchesWords(words, x.from, x.concept));
  const pending = d.mails.filter((m) => m.group !== 'later' && matchesWords(words, m.fromName, m.fromEmail, m.subject));
  // Sin búsqueda, los totales que ya calculó el servidor
  const s = searching ? { events: events.length, hours: hoursOf(events), conflicts: countConflicts(events) } : d.week.stats;
  const found = showResults('now', events.length + dues.length + pending.length);
  slot('title').textContent = weekTitle(w.start);
  slot('sync').innerHTML = syncStatus(d);
  setNotice(notices(d));

  const busiest = [...w.days].sort((a, b) => b.events.length - a.events.length)[0];
  const parts = [];
  parts.push(s.events ? `Tenés <strong>${plural(s.events, 'evento', 'eventos')}</strong> esta semana; el día más cargado es el <strong>${esc(DAYS[dow(busiest.day)])}</strong>.` : 'No tenés eventos esta semana.');
  if (s.conflicts) parts.push(`Hay ${plural(s.conflicts, 'superposición', 'superposiciones')}.`);
  if (pending.length) parts.push(`${plural(pending.length, 'mail espera', 'mails esperan')} respuesta.`);
  if (dues.length) parts.push(`Encontré ${plural(dues.length, 'vencimiento', 'vencimientos')} en tus mails.`);
  const mailsFound = `${plural(pending.length, 'mail pendiente', 'mails pendientes')}${dues.length ? ` y ${plural(dues.length, 'vencimiento', 'vencimientos')}` : ''}`;
  slot('brief').innerHTML = !searching ? parts.join(' ')
    : found ? `Con <strong>«${esc(query)}»</strong>: ${plural(events.length, 'evento', 'eventos')} (${num(s.hours)} h), ${mailsFound}.`
      : `No hay nada con <strong>«${esc(query)}»</strong> en esta semana.`;
  renderNews(d, 3);
  if (!found) return;

  slot('stats').innerHTML = [
    stat({ href: '#wk-title', value: s.events, label: s.events === 1 ? 'evento' : 'eventos' }),
    stat({ href: '#wk-title', value: `${num(s.hours)}&nbsp;h`, label: 'ocupadas' }),
    stat({ href: '#pending-title', value: pending.length, label: 'pendientes' }),
    stat({ href: '#wk-title', value: s.conflicts, label: s.conflicts === 1 ? 'choque' : 'choques', bad: s.conflicts > 0 }),
  ].join('');

  renderDays(w.days, { todayYmd: d.day });

  slot('pending-count').textContent = pending.length ? `${pending.length} ${pending.length === 1 ? 'espera' : 'esperan'} respuesta` : '';
  slot('pending').innerHTML = pending.length ? pending.map((m) => {
    const g = GROUPS.find((x) => x.key === m.group);
    return `
    <li>
      <div class="hs-list-main"><a class="hs-mail-subject" href="${safeUrl(m.link)}"${NEW_TAB}><span>${highlight(m.subject)}</span>${SR_NEW}</a><p class="hs-list-sub"><span>${highlight(m.fromName)}</span> ${accChip(m, m.subject)}</p></div>
      <div class="hs-list-end"><span class="badge ${g.badge}">${g.label}</span>${mailTime(m)}</div>
    </li>`;
  }).join('') : `<li class="hs-empty">${searching ? 'No hay mails pendientes que coincidan.' : 'No hay mails esperando respuesta.'}</li>`;

  const year = d.day.slice(0, 4);
  slot('dues').innerHTML = dues.length ? dues.map((x) => `
    <li>
      <div class="hs-list-main"><p class="hs-list-title">${highlight(x.concept)}</p><p class="hs-list-sub"><span>${highlight(x.from)}</span> ${accChip(x, x.concept)}${x.due ? `<span>Vence ${esc(x.due)}</span>` : ''}</p></div>
      <div class="hs-list-end"><span class="hs-amount">${esc(x.amount)}</span><a class="btn btn-sm" href="${safeUrl(calendarTemplateUrl(x, year))}"${NEW_TAB}>Agendar${SR_NEW}</a></div>
    </li>`).join('') : `<li class="hs-empty">${searching ? 'No hay vencimientos que coincidan.' : 'No encontré vencimientos en tus mails sin leer.'}</li>`;
}

// Los siete días (tira y carrusel). Con `past` (semana anterior) no dice la carga y muestra desde y hasta qué hora
function renderDays(days, { todayYmd = null, past = false } = {}) {
  const searching = words.length > 0;
  slot('daystrip').innerHTML = days.map((day, i) => {
    const n = day.events.length;
    const isToday = day.day === todayYmd;
    const [, , dn] = ymdParts(day.day);
    return `<button type="button" data-day="${i}"${searching && !n ? ' disabled' : ''}${isToday ? ' aria-current="date"' : ''}>
      <span>${DAYS_SHORT[dow(day.day)]}</span><strong>${dn}</strong><span class="sr-only">: ${plural(n, 'evento', 'eventos')}${isToday ? ', hoy' : ''}</span><span class="hs-dots" aria-hidden="true">${'<i></i>'.repeat(Math.min(n, 3))}</span>
    </button>`;
  }).join('');

  const any = days.some((day) => day.events.length);
  slot('no-events').hidden = !searching || any;
  slot('week').hidden = searching && !any;
  slot('week').innerHTML = days.map((day, i) => {
    const n = day.events.length;
    if (searching && !n) return ''; // al buscar, quedan solo los días con coincidencias
    const isToday = day.day === todayYmd;
    const [, , dn] = ymdParts(day.day);
    return `
      <article class="hs-day${isToday ? ' hs-day-today' : ''}" data-day-col="${i}" aria-label="${DAYS[dow(day.day)]} ${dn}"${isToday ? ' aria-current="date"' : ''}>
        <header class="hs-day-head">
          <p class="hs-day-name"><span>${DAYS_SHORT[dow(day.day)]}</span><strong>${dn}</strong>${isToday ? '<span class="badge badge-brand">Hoy</span>' : ''}</p>
          <p class="hs-day-load">${plural(n, 'evento', 'eventos')}${past ? '' : ` · ${LOADS(n)}`}</p>
          <div class="hs-bar" aria-hidden="true"><i data-w="${Math.min(7, n)}"></i></div>
        </header>
        ${n ? `<ul class="hs-day-events">${day.events.map((e) => `
          <li class="hs-day-ev tone-${toneOf(e)}">
            <span class="hs-day-ev-time">${e.allDay ? 'Todo el día' : esc(past ? `${e.startTime} a ${e.endTime}` : e.startTime)}</span>
            <span class="hs-day-ev-title">${highlight(e.title)}</span>
            ${e.location ? `<span class="wk-place">${icon('i-pin')}<span>${highlight(e.location)}</span></span>` : ''}
            ${evChip(e)}
          </li>`).join('')}</ul>` : `<p class="hs-day-free">${icon('i-sun')}${past ? 'Sin eventos' : 'Día libre'}</p>`}
      </article>`;
  }).join('');
  setupCarousel(searching ? -1 : days.findIndex((day) => day.day === todayYmd));
}

/* ---------- Semanas anteriores y futuras ---------- */
async function showOther(monday) {
  const future = weekOffset(monday) > 0;
  const mine = ++turn;
  shown = null;
  slot('find').hidden = false;
  slot('no-results').hidden = true;
  paintHead(monday);
  slot('sync').innerHTML = '';
  slot('notice').innerHTML = '';
  let d = cache.get(monday);
  if (!d) {
    slot('loading').innerHTML = `<p class="muted">Buscando tus eventos ${future ? '' : 'y mails '}de esa semana…</p><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>`;
    showView('loading');
    try {
      d = await api(`/api/today?week=${monday}`);
    } catch (err) {
      if (mine !== turn || err.message === 'Sesión vencida') return;
      slot('loading').innerHTML = '';
      slot('notice').innerHTML = `<div class="banner banner-bad" role="alert">${icon('i-alert')}<p>${esc(err.message)} <button class="btn-link" type="button" data-week-retry>Reintentar</button></p></div>`;
      return;
    }
    // Con una cuenta caída no se recuerda: al volver, se intenta de nuevo
    if (Object.values(d.sources).every((x) => x.ok)) cache.set(monday, d);
    if (mine !== turn) return;
  }
  shown = d;
  paint = future ? renderNext : renderPast;
  renderWeekFilter(d);
  repaint();
}

// El filtro sale de las cuentas conectadas, así no cambia de una semana a otra
function renderWeekFilter(d) {
  const pills = slot('week-filter');
  renderLabelPills(pills, d.labels.map((l) => ({ label: l })));
  if (pills.hidden || !d.labels.some((l) => l.name === label)) label = 'all';
  pills.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', String(p.dataset.filter === label)));
}

function weekNotices(d) {
  if (!accountsOf(d).length) return notices(d);
  const out = [];
  const failed = Object.entries(d.sources).filter(([, x]) => !x.ok).map(([key]) => sourceName(key));
  if (failed.length) out.push(`<div class="banner banner-warn" role="status">${icon('i-alert')}<p><strong>No pudimos leer ${esc(failed.join(', '))}.</strong> Lo que ves es del resto de tus cuentas. <button class="btn-link" type="button" data-week-retry>Reintentar</button> o revisá la conexión en <a href="ajustes.html#cuentas">Ajustes</a>.</p></div>`);
  if (d.limited) out.push(`<div class="banner" role="status">${icon('i-info')}<p>Hubo muchos mails esa semana: mostramos los más recientes de cada cuenta.</p></div>`);
  return out.join('');
}

const mine = (x) => label === 'all' || x.label?.name === label; // filtro por cuenta

function renderPast(d, query) {
  const days = d.week.days.map((day) => ({ ...day, events: day.events.filter((e) => mine(e) && eventMatches(e)) }));
  const events = uniqueEvents(days);
  const hours = hoursOf(events);
  const mailMatches = (m) => mine(m) && matchesWords(words, ...m.people, m.subject);
  const sent = d.sent.filter(mailMatches);
  const received = d.received.filter(mailMatches);
  const found = showResults('past', events.length + sent.length + received.length);
  const busiest = [...days].sort((a, b) => b.events.length - a.events.length)[0];

  setNotice(weekNotices(d));
  if (words.length) {
    slot('brief').innerHTML = found ? `Con <strong>«${esc(query)}»</strong>: ${plural(events.length, 'evento', 'eventos')} (${num(hours)} h), ${plural(sent.length, 'mail enviado', 'mails enviados')} y ${plural(received.length, 'recibido', 'recibidos')}.`
      : `No hay nada con <strong>«${esc(query)}»</strong> en esa semana${label === 'all' ? '' : `, en la cuenta ${esc(label)}`}.`;
  } else slot('brief').innerHTML = [
    events.length ? `Tuviste <strong>${plural(events.length, 'evento', 'eventos')}</strong> y ${num(hours)} h ocupadas; el día más cargado fue el <strong>${esc(DAYS[dow(busiest.day)])}</strong>.` : 'No hay eventos para mostrar de esa semana.',
    sent.length || received.length ? `Enviaste ${plural(sent.length, 'mail', 'mails')} y recibiste ${received.length}.` : 'Tampoco hay mails.',
  ].join(' ');
  if (!found) return;
  slot('stats').innerHTML = [
    stat({ href: '#wk-title', value: events.length, label: events.length === 1 ? 'evento' : 'eventos' }),
    stat({ href: '#wk-title', value: `${num(hours)}&nbsp;h`, label: 'ocupadas' }),
    stat({ href: '#mails-title', value: sent.length, label: sent.length === 1 ? 'enviado' : 'enviados' }),
    stat({ href: '#mails-title', value: received.length, label: received.length === 1 ? 'recibido' : 'recibidos' }),
  ].join('');
  renderDays(days, { past: true });
  slot('n-sent').textContent = sent.length;
  slot('n-received').textContent = received.length;
  renderWeekMails(box === 'sent' ? sent : received, box === 'sent' ? received.length : sent.length);
}

function renderNext(d, query) {
  const days = d.week.days.map((day) => ({ ...day, events: day.events.filter((e) => mine(e) && eventMatches(e)) }));
  const events = uniqueEvents(days);
  const hours = hoursOf(events);
  const conflicts = countConflicts(events);
  const busyDays = days.filter((day) => day.events.length).length;
  const found = showResults('next', events.length);
  const busiest = [...days].sort((a, b) => b.events.length - a.events.length)[0];

  setNotice(weekNotices(d));
  if (words.length) {
    slot('brief').innerHTML = found ? `Con <strong>«${esc(query)}»</strong>: ${plural(events.length, 'evento', 'eventos')} (${num(hours)} h).`
      : `No hay nada con <strong>«${esc(query)}»</strong> en esa semana${label === 'all' ? '' : `, en la cuenta ${esc(label)}`}.`;
  } else slot('brief').innerHTML = [
    events.length ? `Tenés <strong>${plural(events.length, 'evento', 'eventos')}</strong> y ${num(hours)} h ocupadas; el día más cargado es el <strong>${esc(DAYS[dow(busiest.day)])}</strong>.` : 'Todavía no hay eventos para mostrar de esa semana.',
    conflicts ? `Hay ${plural(conflicts, 'superposición', 'superposiciones')}.` : '',
  ].join(' ');
  if (!found) return;
  slot('stats').innerHTML = [
    stat({ href: '#wk-title', value: events.length, label: events.length === 1 ? 'evento' : 'eventos' }),
    stat({ href: '#wk-title', value: `${num(hours)}&nbsp;h`, label: 'ocupadas' }),
    stat({ href: '#wk-title', value: busyDays, label: busyDays === 1 ? 'día con eventos' : 'días con eventos' }),
    stat({ href: '#wk-title', value: conflicts, label: conflicts === 1 ? 'choque' : 'choques', bad: conflicts > 0 }),
  ].join('');
  renderDays(days);
}

// «Para: Ana y 2 más» / «De: Ana». Al buscar, va primero la persona que coincide
function peopleText(people) {
  if (!people.length) return '(sin destinatario)';
  const first = people.find((p) => words.some((word) => matchesWords([word], p))) || people[0];
  return `${first}${people.length > 1 ? ` y ${people.length - 1} más` : ''}`;
}

// inOther: cuántos hay en la otra pestaña, para ofrecerla si en esta no hay ninguno
function renderWeekMails(mails, inOther) {
  const byDay = [...new Set(mails.map((m) => m.day))];
  slot('week-mails').innerHTML = byDay.length ? byDay.map((day) => {
    const items = mails.filter((m) => m.day === day);
    return `<section>
      <h3 class="wk-mail-day">${cap(DAYS[dow(day)])} ${ymdParts(day)[2]} <span>${plural(items.length, 'mail', 'mails')}</span></h3>
      <ul class="hs-list">${items.map((m) => `
        <li>
          <div class="hs-list-main"><a class="hs-mail-subject" href="${safeUrl(m.link)}"${NEW_TAB}><span>${highlight(m.subject)}</span>${SR_NEW}</a><p class="hs-list-sub"><span>${box === 'sent' ? 'Para' : 'De'}: ${highlight(peopleText(m.people))}</span> ${accChip(m, m.subject)}</p></div>
          <div class="hs-list-end"><time class="hs-mail-time" datetime="${esc(m.date)}">${esc(m.time)}</time></div>
        </li>`).join('')}</ul>
    </section>`;
  }).join('') : `<p class="hs-empty">No hay mails ${box === 'sent' ? 'enviados' : 'recibidos'} ${words.length ? 'que coincidan' : 'para mostrar de esa semana'}.${words.length && inOther ? ` <button class="btn-link" type="button" data-box-other>Ver ${inOther} en ${box === 'sent' ? 'Recibidos' : 'Enviados'}</button>` : ''}</p>`;
}

// Cambia de semana y la deja en la URL, así «Atrás» del navegador y recargar funcionan
function openWeek(monday) {
  history.pushState(null, '', monday ? `?semana=${monday}` : location.pathname);
  showAsked();
}

function showAsked() {
  const monday = askedWeek();
  if (monday) return showOther(monday);
  if (!$('[data-view="now"]').hidden) return undefined;
  slot('loading').innerHTML = '<p class="muted">Cargando tu semana…</p><div class="skeleton"></div><div class="skeleton"></div>';
  slot('notice').innerHTML = '';
  slot('no-results').hidden = true;
  showView('loading');
  keepCache = true;
  return rerender();
}

let weeksBound = false;
function bindWeeks() {
  if (weeksBound) return;
  weeksBound = true;
  window.addEventListener('popstate', showAsked);
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-week-go]')?.dataset.weekGo;
    if (go) {
      const monday = go === 'now' ? currentMonday() : addDays(askedWeek() || currentMonday(), go === 'prev' ? -7 : 7);
      openWeek(monday === currentMonday() ? null : monday);
    } else if (e.target.closest('[data-week-retry]')) showAsked();
    else if (e.target.closest('[data-search-clear]')) {
      $('#week-search').value = '';
      repaint();
      $('#week-search').focus();
    } else if (e.target.closest('[data-box-other]')) {
      const other = $('input[name="box"]:not(:checked)');
      other.checked = true;
      box = other.value;
      repaint();
      other.focus();
    }
  });
  slot('week-filter').addEventListener('ui:filter', (e) => { label = e.detail.value; repaint(); });
  document.querySelectorAll('input[name="box"]').forEach((r) => r.addEventListener('change', () => { box = r.value; repaint(); }));
  const input = $('#week-search');
  input.addEventListener('input', repaint);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { input.value = ''; repaint(); } });
}

// Carrusel de días: 1 en el celu (con un pedacito del siguiente), 3 en tablet y 4 en desktop
function setupCarousel(todayIdx) {
  const track = slot('week');
  const cols = () => [...track.children];
  const step = () => cols()[0].getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || 0);
  const perView = () => Math.max(1, Math.floor((track.clientWidth + 1) / step()));
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go = (i) => {
    const col = $(`[data-day-col="${i}"]`, track);
    if (col) track.scrollTo({ left: col.offsetLeft - cols()[0].offsetLeft, behavior: reduce() ? 'auto' : 'smooth' });
  };

  // Arranca en ayer y hoy (en el celu, en hoy)
  if (todayIdx >= 0) {
    const visible = perView();
    const start = Math.max(0, Math.min(todayIdx - (visible > 2 ? 1 : 0), cols().length - visible));
    track.scrollTo({ left: cols()[start].offsetLeft - cols()[0].offsetLeft, behavior: 'instant' });
  } else track.scrollTo({ left: 0, behavior: 'instant' });

  const sync = () => {
    const prev = $('[data-carousel="prev"]');
    const next = $('[data-carousel="next"]');
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft >= track.scrollWidth - track.clientWidth - 2;
    const box = track.getBoundingClientRect();
    cols().forEach((c) => {
      const r = c.getBoundingClientRect();
      $(`[data-day="${c.dataset.dayCol}"]`)?.classList.toggle('hs-in-view', r.left >= box.left - 4 && r.right <= box.right + 4);
    });
  };
  sync();
  if (carouselBound) return;
  carouselBound = true;
  track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
  window.addEventListener('resize', sync);
  $('[data-carousel="prev"]').addEventListener('click', () => track.scrollBy({ left: -step() * perView(), behavior: reduce() ? 'auto' : 'smooth' }));
  $('[data-carousel="next"]').addEventListener('click', () => track.scrollBy({ left: step() * perView(), behavior: reduce() ? 'auto' : 'smooth' }));
  slot('daystrip').addEventListener('click', (e) => { const b = e.target.closest('[data-day]'); if (b) go(Number(b.dataset.day)); });
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); track.scrollBy({ left: step(), behavior: reduce() ? 'auto' : 'smooth' }); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); track.scrollBy({ left: -step(), behavior: reduce() ? 'auto' : 'smooth' }); }
  });
}
