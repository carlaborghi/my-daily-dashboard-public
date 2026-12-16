/* Hoy: lo próximo, la agenda del día, los mails por prioridad y las novedades. */
import { $, slot, esc, safeUrl, icon, NEW_TAB, SR_NEW, toast, api, forUser, DAYS, MONTHS, ymdParts, dow, cap, hhmm, plural, localYmd } from '../core.js';
import { GROUPS, accountsOf, accChip, syncStatus, notices, renderEmpty, renderNews, stat, mailTime, toneOf, evChip, renderLabelPills } from '../pieces.js';

let todayView = null;
let bound = false;
let mailTab = 'urgent';

function nextEvent(events) {
  const now = Date.now();
  return events.filter((e) => !e.allDay && new Date(e.end).getTime() > now).sort((a, b) => a.start.localeCompare(b.start))[0];
}

function renderNext(events) {
  const el = slot('next');
  const e = nextEvent(events);
  if (!e) { el.hidden = true; return; }
  const mins = Math.round((new Date(e.start).getTime() - Date.now()) / 60000);
  // Cuánto falta, en texto: «Ahora», «En 25m», «En 2h», «En 3h 20m»
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const when = mins <= 0 ? 'Ahora' : `En ${[h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ')}`;
  el.innerHTML = `
    <p class="hs-next-when"><strong>${when}</strong></p>
    <div class="hs-next-body">
      <p class="hs-next-label" id="next-label">Lo próximo · ${esc(e.startTime)} a ${esc(e.endTime)}</p>
      <p class="hs-next-title">${esc(e.title)}</p>
      <div class="hs-next-meta">${evChip(e)}${e.location ? `<span>${icon('i-pin', 'icon icon-inline')}${esc(e.location)}</span>` : ''}
        ${e.video ? `<a class="btn btn-sm" href="${safeUrl(e.video)}"${NEW_TAB}>${icon('i-video')}Unirme${SR_NEW}</a>` : ''}</div>
      ${e.conflicts?.length ? `<p class="hs-next-warn">${icon('i-alert', 'icon icon-inline')}Se superpone con «${esc(e.conflicts[0])}»</p>` : ''}
    </div>`;
  el.hidden = false;
}

function briefToday(d, mails) {
  const evs = d.today.events;
  const timed = evs.filter((e) => !e.allDay);
  const urgent = mails.filter((m) => m.group === 'urgent');
  const conflict = timed.find((e) => e.conflicts?.length);
  const parts = [];
  if (!evs.length) parts.push('No tenés eventos hoy.');
  else parts.push(`Tenés <strong>${plural(evs.length, 'evento', 'eventos')}</strong>${timed.length ? `; el primero es a las ${esc(timed[0].startTime)} (${esc(timed[0].title)})` : ''}.`);
  if (conflict) parts.push(`Ojo: ${esc(conflict.title)} se superpone con ${esc(conflict.conflicts[0])} a las ${esc(conflict.startTime)}.`);
  if (urgent.length) parts.push(`Hay <strong>${plural(urgent.length, 'mail urgente', 'mails urgentes')}</strong>, empezando por «${esc(urgent[0].subject)}».`);
  else if (mails.length) parts.push('No hay mails urgentes.');
  return parts.join(' ');
}

function renderAgenda(filter = 'all') {
  const { events, live } = todayView;
  const list = filter === 'all' ? events : events.filter((e) => e.label?.name === filter);
  slot('agenda-count').textContent = plural(list.length, 'evento', 'eventos');
  const now = Date.now();
  let nowShown = !live;
  slot('agenda').innerHTML = list.length ? list.map((e) => {
    let line = '';
    if (!e.allDay && !nowShown && new Date(e.start).getTime() > now) {
      nowShown = true;
      const t = hhmm(new Date().toISOString());
      line = `<li class="hs-now" aria-label="Ahora, ${t}">${t}</li>`;
    }
    const past = live && !e.allDay && new Date(e.end).getTime() <= now;
    const meta = [
      e.location ? `<span>${icon('i-pin')}${esc(e.location)}</span>` : '',
      e.video && !past ? `<a href="${safeUrl(e.video)}"${NEW_TAB}>${icon('i-video')}Unirme${SR_NEW}</a>` : '',
    ].join('');
    return `${line}
      <li class="hs-ev tone-${toneOf(e)}${past ? ' hs-ev-past' : ''}${e.allDay ? ' hs-ev-allday' : ''}">
        <span class="hs-ev-time">${e.allDay ? 'Todo el día' : `${esc(e.startTime)}<span>${esc(e.endTime)}</span>`}</span>
        <div class="hs-ev-body">
          <div class="hs-ev-top"><p class="hs-ev-title">${esc(e.title)}</p>${evChip(e)}</div>
          ${meta ? `<p class="hs-ev-meta">${meta}</p>` : ''}
          ${(e.conflicts || []).map((c) => `<p class="hs-ev-warn">${icon('i-alert')}Se superpone con «${esc(c)}»</p>`).join('')}
        </div>
      </li>`;
  }).join('') : `<li class="hs-empty">${events.length ? 'No hay eventos con esta etiqueta hoy.' : 'No tenés eventos hoy.'}</li>`;
}

const mailItem = (m) => `
  <li class="hs-mail" data-mail="${esc(m.id)}" data-label="${esc(m.label?.name || '')}">
    <p class="hs-mail-top"><span class="hs-mail-from">${esc(m.fromName)}</span>${accChip(m, m.subject)}${mailTime(m)}</p>
    <a class="hs-mail-subject" href="${safeUrl(m.link)}"${NEW_TAB}>${esc(m.subject)}${SR_NEW}</a>
    ${m.why ? `<p class="hs-mail-why">${esc(m.why)}</p>` : ''}
    <div class="hs-mail-actions">
      <button class="btn btn-ghost btn-sm" type="button" data-mail-action="done" aria-label="Hecho: marcar «${esc(m.subject)}» como hecho">${icon('i-check')}Hecho</button>
      <button class="btn btn-ghost btn-sm" type="button" data-mail-action="snooze" aria-label="Mañana: posponer «${esc(m.subject)}» para mañana">${icon('i-clock')}Mañana</button>
      ${m.group === 'urgent' && m.rule !== 'vip' && m.fromEmail ? `<button class="btn btn-ghost btn-sm" type="button" data-not-urgent="${esc(m.fromEmail)}" aria-label="No es urgente: los mails de ${esc(m.fromEmail)} dejan de ir a Urgente">${icon('i-down')}No es urgente</button>` : ''}
    </div>
  </li>`;

function renderMails(mails) {
  // Pestaña inicial: la primera prioridad con mails
  mailTab = (GROUPS.find((g) => mails.some((m) => m.group === g.key)) || GROUPS[0]).key;
  slot('mail-tabs').innerHTML = GROUPS.map((g) => `
    <button type="button" role="tab" id="tab-${g.key}" aria-controls="grp-${g.key}" aria-selected="${g.key === mailTab}" tabindex="${g.key === mailTab ? 0 : -1}" data-tab="${g.key}">
      ${g.short} <span class="hs-n${g.key === 'urgent' ? ' hs-n-bad' : ''}" data-tab-count="${g.key}"></span>
    </button>`).join('');
  slot('mails').innerHTML = GROUPS.map((g) => {
    const items = mails.filter((m) => m.group === g.key);
    return `
      <section class="hs-mail-group${g.key === mailTab ? ' is-active' : ''}" id="grp-${g.key}" role="tabpanel" aria-labelledby="tab-${g.key}" data-group="${g.key}">
        <h3 class="hs-mail-group-title"><span class="badge ${g.badge}">${g.label}</span><span class="muted" data-count></span></h3>
        <ul class="hs-mail-list">${items.map(mailItem).join('')}</ul>
        <p class="hs-empty" data-empty hidden>${g.empty}</p>
      </section>`;
  }).join('');
  refreshCounts();
}

function selectTab(key, focus = false) {
  mailTab = key;
  document.querySelectorAll('[data-tab]').forEach((b) => {
    const on = b.dataset.tab === key;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  document.querySelectorAll('.hs-mail-group').forEach((g) => g.classList.toggle('is-active', g.dataset.group === key));
}

// Filtro de mails por etiqueta de la cuenta ('all' = todas)
function filterMails(value) {
  document.querySelectorAll('.hs-mail[data-label]').forEach((li) => { li.toggleAttribute('data-off', value !== 'all' && li.dataset.label !== value); });
  refreshCounts();
}

function refreshCounts() {
  document.querySelectorAll('.hs-mail-group').forEach((g) => {
    const n = g.querySelectorAll('.hs-mail:not([hidden]):not([data-off])').length;
    g.querySelector('[data-count]').textContent = String(n);
    g.querySelector('[data-empty]').hidden = n > 0;
    const tab = $(`[data-tab-count="${g.dataset.group}"]`);
    if (tab) { tab.textContent = String(n); tab.classList.toggle('hs-n-zero', n === 0); }
  });
}

export async function render() {
  const d = await api('/api/today');
  if (d.empty) return renderEmpty();
  slot('eyebrow').textContent = cap(DAYS[dow(d.day)]);
  const [, mo, dd] = ymdParts(d.day);
  slot('title').textContent = `${dd} de ${MONTHS[mo - 1]}`;
  slot('sync').innerHTML = syncStatus(d);
  slot('notice').innerHTML = notices(d);
  const events = d.today.events;
  todayView = { events, live: d.day === localYmd(new Date()) };
  renderNext(todayView.live ? events : []);
  slot('brief').innerHTML = briefToday(d, d.mails);

  const urgent = d.mails.filter((m) => m.group === 'urgent').length;
  slot('stats').innerHTML = [
    stat({ href: '#agenda', value: events.length, label: events.length === 1 ? 'evento' : 'eventos' }),
    stat({ href: '#mails', value: urgent, label: urgent === 1 ? 'urgente' : 'urgentes', bad: urgent > 0 }),
    stat({ href: '#mails', value: d.mails.length, label: 'sin leer' }),
    d.newsPrefs?.enabled === false ? '' : stat({ href: '#novedades', value: d.news.length, label: d.news.length === 1 ? 'novedad' : 'novedades' }),
  ].join('');

  renderLabelPills(slot('agenda-filters'), events);
  renderAgenda();

  const mailAccounts = accountsOf(d);
  slot('mail-note').textContent = mailAccounts.length ? 'Sin leer · últimos 2 días' : '';
  renderLabelPills(slot('mail-filters'), d.mails);
  renderMails(d.mails);
  renderNews(d, 5);

  if (!bound) {
    bound = true;
    slot('agenda-filters').addEventListener('ui:filter', (e) => renderAgenda(e.detail?.value || 'all'));
    slot('mail-filters').addEventListener('ui:filter', (e) => filterMails(e.detail?.value || 'all'));
    slot('mail-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) selectTab(b.dataset.tab); });
    slot('mail-tabs').addEventListener('keydown', (e) => {
      if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
      const keys = GROUPS.map((g) => g.key);
      const i = keys.indexOf(mailTab) + (e.key === 'ArrowRight' ? 1 : -1);
      selectTab(keys[(i + keys.length) % keys.length], true);
    });
  }
}

/* ---------- Acciones sobre los mails ---------- */
const setMail = (id, action) => api('/api/mail-state', { method: 'POST', data: { id, action } });

document.addEventListener('click', async (e) => {
  const t = e.target;

  // «No es urgente»: crea la regla «Nunca urgente» con el remitente y pasa sus mails urgentes a Importante
  const notUrgent = t.closest('[data-not-urgent]');
  if (notUrgent) {
    const email = notUrgent.dataset.notUrgent;
    const moved = [...document.querySelectorAll('#grp-urgent [data-not-urgent]')].filter((b) => b.dataset.notUrgent === email).map((b) => b.closest('[data-mail]'));
    const target = $('#grp-important .hs-mail-list');
    const why = new Map(moved.map((li) => [li, li.querySelector('.hs-mail-why')?.textContent || '']));
    const place = (toImportant) => {
      for (const li of moved) {
        (toImportant ? target : $('#grp-urgent .hs-mail-list')).prepend(li);
        const p = li.querySelector('.hs-mail-why');
        if (p) p.textContent = toImportant ? `Está en tu lista «Nunca urgente» (${email}).` : why.get(li);
        li.querySelector('[data-not-urgent]').hidden = toImportant;
      }
      refreshCounts();
    };
    notUrgent.disabled = true;
    try {
      const { rule } = await api(forUser('/api/rules'), { method: 'POST', data: { kind: 'not_urgent', value: email } });
      place(true);
      toast(`Los mails de ${email} ya no van a Urgente`, {
        action: 'Deshacer',
        onAction: async () => {
          try {
            await api(forUser(`/api/rules?id=${encodeURIComponent(rule.id)}`), { method: 'DELETE' });
            place(false);
          } catch (err) {
            toast(err.message, { type: 'error' });
          }
        },
      });
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      notUrgent.disabled = false;
    }
    return;
  }

  const act = t.closest('[data-mail-action]');
  if (act) {
    const li = act.closest('[data-mail]');
    const id = li.dataset.mail;
    const action = act.dataset.mailAction;
    li.hidden = true;
    refreshCounts();
    try {
      await setMail(id, action);
      toast(action === 'done' ? 'Marcado como hecho' : 'Pospuesto para mañana', {
        action: 'Deshacer',
        onAction: async () => {
          li.hidden = false;
          refreshCounts();
          await setMail(id, 'undo').catch((err) => toast(err.message, { type: 'error' }));
        },
      });
    } catch (err) {
      li.hidden = false;
      refreshCounts();
      toast(err.message, { type: 'error' });
    }
  }
});
