/* Admin › un usuario › Conexiones: estado de sus fuentes, su Telegram, sus reglas de mails y sus novedades. */
import { $, slot, esc, icon, toast, api, forUser, targetId, hhmm } from '../core.js';
import { lblChip, googleKeys } from '../pieces.js';
import { loadViewed } from '../user-admin.js';
import { paintTelegramLink } from '../telegram.js';

export async function render() {
  const [, s, r] = await Promise.all([loadViewed('conexiones'), api(forUser('/api/settings')), api(forUser('/api/rules'))]);
  const src = s.sources || {};
  const status = (key) => {
    const x = src[key];
    if (!x) return '<span class="badge">Esperando actualización</span>';
    return x.ok ? '<span class="badge badge-ok">Al día</span>' : '<span class="badge badge-warn">Con problemas</span>';
  };
  const when = (key) => (src[key]?.at ? `Hoy ${esc(hhmm(src[key].at))}` : '—');
  const err = (key) => (src[key] && !src[key].ok ? `<p class="cell-sub">${esc(src[key].error)}</p>` : '');
  // Una fila por fuente de cada cuenta conectada, con su etiqueta
  const accounts = s.accounts || [];
  const google = accounts.filter((a) => a.provider === 'google');
  const icloud = accounts.find((a) => a.provider === 'icloud');
  const kind = (a) => `${esc(a.email)} ${lblChip({ name: a.label, color: a.color })}`;
  const googleRows = google.length
    ? google.flatMap((a) => {
      const [cal, mail] = googleKeys(a.email, src);
      return [{ name: 'Google Calendar', kind: kind(a), key: cal }, { name: 'Gmail', kind: kind(a), key: mail }];
    })
    : [{ name: 'Google Calendar', kind: 'Calendario', off: true }, { name: 'Gmail', kind: 'Mail', off: true }];
  const rows = [
    ...googleRows,
    { name: 'iCloud Calendar', kind: icloud ? kind(icloud) : 'Calendario', key: 'icloud_calendar', off: !icloud },
    { name: 'iCloud Mail', kind: icloud ? kind(icloud) : 'Mail', key: 'icloud_mail', off: !icloud },
    { name: 'Blog de Anthropic', kind: 'Novedades · anthropic.com/news', key: 'anthropic_news' },
    { name: 'Release notes de la API', kind: 'Novedades · API de Claude', key: 'claude_api' },
    { name: 'Changelog de Claude Code', kind: 'Novedades · Claude Code', key: 'claude_code' },
  ];
  slot('sources').innerHTML = `<div class="table-wrap"><table class="table stack-mobile">
    <thead><tr><th>Fuente</th><th>Actualizado</th><th>Estado</th></tr></thead>
    <tbody>${rows.map((x) => `
      <tr>
        <td data-mobile="main"><div class="cell-main">${x.name}</div><div class="cell-sub acc-line acc-email">${x.kind}</div>${x.off ? '' : err(x.key)}</td>
        <td data-mobile="meta" data-label="Actualizado">${x.off ? '—' : when(x.key)}</td>
        <td data-mobile="end">${x.off ? '<span class="badge">No conectado</span>' : status(x.key)}</td>
      </tr>`).join('')}
    </tbody></table></div>`;

  renderTelegram(s.telegram);
  renderRules(r.rules);
  const form = $('[data-news-form]');
  const days = form.querySelector(`input[name="maxDays"][value="${s.news.maxDays}"]`);
  if (days) days.checked = true;
  setNewsSwitch(s.news.enabled);
}

// Telegram: si está vinculado (y con qué chat); los días y el contenido van en Notificaciones
function renderTelegram(tg) {
  slot('tg-badge').innerHTML = tg.linked ? '<span class="badge badge-ok">Vinculado</span>' : '<span class="badge">Sin vincular</span>';
  slot('tg-sub').textContent = tg.linked ? `Vinculado${tg.chatName ? ` con ${tg.chatName}` : ''}` : 'Para el resumen de la mañana con el bot del dashboard';
  paintTelegramLink(tg);
  $('[data-tg-notif]').href = `notificaciones.html?id=${targetId()}`;
}

// Switch «Mostrarle novedades»: apagado deshabilita la elección de días.
function setNewsSwitch(on) {
  const sw = $('[data-news-switch]');
  sw.setAttribute('aria-checked', String(on));
  $('[data-news-state]').textContent = on ? 'Sí' : 'No';
  $('[data-news-days]').disabled = !on;
  $('[data-news-off-hint]').hidden = on;
  $('[data-news-hint]').textContent = on
    ? 'Las ve en Hoy, en Semana y en el resumen de la mañana.'
    : 'No le aparecen en Hoy, en Semana ni en el resumen de la mañana.';
}

/* ---------- Reglas de mails ---------- */
const chip = (rule) => `<li class="chip" data-rule-id="${rule.id}"><span>${esc(rule.value)}</span><button class="chip-x" type="button" data-rule-remove aria-label="Quitar ${esc(rule.value)}">${icon('i-x')}</button></li>`;

function renderRules(rules) {
  for (const kind of ['vip', 'later', 'not_urgent']) {
    const list = $(`[data-rules="${kind}"]`);
    const items = rules.filter((x) => x.kind === kind);
    list.innerHTML = items.length ? items.map(chip).join('') : '<li class="cell-sub">Todavía no hay ninguno.</li>';
  }
}

document.addEventListener('click', async (e) => {
  const t = e.target;

  const newsSwitch = t.closest('[data-news-switch]');
  if (newsSwitch) {
    setNewsSwitch(newsSwitch.getAttribute('aria-checked') !== 'true');
    return;
  }

  const remove = t.closest('[data-rule-remove]');
  if (remove) {
    const li = remove.closest('.chip');
    const value = li.querySelector('span').textContent;
    const kind = li.closest('[data-rules]').dataset.rules;
    li.hidden = true;
    try {
      await api(forUser(`/api/rules?id=${encodeURIComponent(li.dataset.ruleId)}`), { method: 'DELETE' });
      toast(`Quitaste «${value}»`, {
        action: 'Deshacer',
        onAction: async () => {
          const { rule } = await api(forUser('/api/rules'), { method: 'POST', data: { kind, value } });
          li.dataset.ruleId = rule.id;
          li.hidden = false;
        },
      });
    } catch (err) {
      li.hidden = false;
      toast(err.message, { type: 'error' });
    }
  }
});

document.addEventListener('submit', async (e) => {
  const ruleForm = e.target.closest('[data-rule-form]');
  if (ruleForm) {
    e.preventDefault();
    const input = ruleForm.querySelector('input');
    const value = input.value.trim();
    if (!value) { input.focus(); return; }
    try {
      const { rule } = await api(forUser('/api/rules'), { method: 'POST', data: { kind: ruleForm.dataset.ruleForm, value } });
      const list = $(`[data-rules="${rule.kind}"]`);
      list.querySelector('.cell-sub')?.remove();
      if (!list.querySelector(`[data-rule-id="${rule.id}"]`)) list.insertAdjacentHTML('beforeend', chip(rule));
      input.value = '';
      toast(`Agregaste «${rule.value}». Se aplica desde la próxima actualización.`);
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
    return;
  }

  const newsForm = e.target.closest('[data-news-form]');
  if (newsForm) {
    e.preventDefault();
    const news = {
      enabled: newsForm.querySelector('[data-news-switch]').getAttribute('aria-checked') === 'true',
      maxDays: Number(newsForm.querySelector('input[name="maxDays"]:checked')?.value),
    };
    try {
      await api(forUser('/api/settings'), { method: 'POST', data: { news } });
      toast(news.enabled ? `Listo: va a ver novedades de hasta ${news.maxDays} días` : 'Listo: no va a ver novedades');
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  }
});
