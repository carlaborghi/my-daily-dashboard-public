/* Ajustes: las cuentas del propio usuario (Google, iCloud, etiquetas) y su Telegram. */
import { $, slot, esc, icon, toast, api, hhmm } from '../core.js';
import { LABEL_COLORS, lblClass, lblChip, googleKeys } from '../pieces.js';
import { rerender } from '../session.js';
import '../telegram.js';

let myAccounts = []; // cuentas del usuario (para la ventana de etiqueta)

export async function render() {
  const params = new URLSearchParams(location.search);
  const result = params.get('google');
  const added = params.get('nueva');
  if (result === 'ok') toast(added ? `Conectaste ${added}. Ya actualicé tu resumen.` : 'Google conectado. Ya actualicé tu resumen.');
  if (result === 'error') toast('No se pudo conectar Google. Probá de nuevo.', { type: 'error' });
  if (result) history.replaceState(null, '', 'ajustes.html');

  const s = await api('/api/settings');
  myAccounts = s.accounts || [];
  const src = s.sources || {};
  const state = (keys) => {
    const x = keys.map((k) => src[k]).filter(Boolean);
    if (!x.length) return '<span class="badge">Esperando actualización</span>';
    return x.every((v) => v.ok) ? '<span class="badge badge-ok">Al día</span>' : '<span class="badge badge-warn">Con problemas</span>';
  };
  const updated = (key) => (src[key]?.at ? ` · Actualizado hoy ${esc(hhmm(src[key].at))}` : '');
  const errors = (keys) => keys.filter((k) => src[k] && !src[k].ok).map((k) => `<p class="cell-sub">${esc(src[k].error)}</p>`).join('');
  const google = myAccounts.filter((a) => a.provider === 'google');
  const icloud = myAccounts.filter((a) => a.provider === 'icloud');

  const row = (a, { ic, what, keys, disconnect }) => `
    <li class="channel">
      <span class="channel-icon" aria-hidden="true">${icon(ic)}</span>
      <div class="channel-body">
        <p class="cell-main acc-line"><span class="acc-email">${esc(a.email)}</span>${a.label ? lblChip({ name: a.label, color: a.color }) : '<span class="lbl lbl-none">Sin etiqueta</span>'}</p>
        <p class="cell-sub">${what}${updated(keys[0])}</p>
        ${errors(keys)}
      </div>
      <div class="conn-actions">
        ${state(keys)}
        <button class="btn btn-sm" type="button" data-label-edit="${esc(a.provider)}" data-email="${esc(a.email)}" aria-label="Editar la etiqueta de ${esc(a.email)}">${icon('i-tag')}Etiqueta</button>
        ${disconnect}
      </div>
    </li>`;
  const empty = (text) => `<li class="mail-empty">${icon('i-info', 'icon icon-inline')}<span>${text}</span></li>`;

  slot('accounts').innerHTML = `
    <section class="acc-section" aria-labelledby="acc-google">
      <div class="acc-section-head">
        <div>
          <h3 class="acc-section-title" id="acc-google">Google</h3>
          <p class="cell-sub">Calendar y Gmail. Podés conectar todas las cuentas que quieras.</p>
        </div>
        <span class="spacer"></span>
        <a class="btn btn-primary btn-sm" href="/api/google/connect">${icon('i-plus')}${google.length ? 'Conectar otra cuenta' : 'Conectar Google'}</a>
      </div>
      <ul class="channel-list conn-list">
        ${google.length ? google.map((a) => row(a, {
          ic: 'i-calendar', what: 'Calendar y Gmail', keys: googleKeys(a.email, src),
          disconnect: `<button class="btn btn-sm" type="button" data-google-disconnect="${esc(a.email)}" aria-label="Desconectar ${esc(a.email)}">Desconectar</button>`,
        })).join('') : empty('Todavía no conectaste ninguna cuenta de Google.')}
      </ul>
    </section>
    <section class="acc-section" aria-labelledby="acc-icloud">
      <div class="acc-section-head">
        <div>
          <h3 class="acc-section-title" id="acc-icloud">iCloud</h3>
          <p class="cell-sub">Calendario, mail y cumpleaños de tus contactos.</p>
        </div>
        <span class="spacer"></span>
        ${icloud.length ? '' : '<button class="btn btn-primary btn-sm" type="button" data-open="icloud-dialog">Conectar iCloud</button>'}
      </div>
      <ul class="channel-list conn-list">
        ${icloud.length ? icloud.map((a) => row(a, {
          ic: 'i-inbox', what: 'Calendario, mail y cumpleaños', keys: ['icloud_calendar', 'icloud_mail'],
          disconnect: '<button class="btn btn-sm" type="button" data-icloud-disconnect>Desconectar</button>',
        })).join('') : empty('iCloud no está conectado.')}
      </ul>
    </section>
    ${telegramSection(s.telegram)}`;

  // Cuenta recién conectada: pedir la etiqueta
  const fresh = added && myAccounts.find((a) => a.provider === 'google' && a.email === added.toLowerCase());
  if (fresh) openLabelDialog(fresh, true);
}

// Cada usuario vincula su Telegram; los días y el contenido los maneja un admin
function telegramSection(tg) {
  if (!tg) return '';
  const days = tg.days === 'weekdays' ? 'de lunes a viernes' : 'todos los días';
  const linked = `
      <li class="channel">
        <span class="channel-icon" aria-hidden="true">${icon('i-send')}</span>
        <div class="channel-body">
          <p class="cell-main">${esc(tg.chatName || 'Tu chat de Telegram')}</p>
          <p class="cell-sub">${tg.enabled ? `Resumen de la mañana ${days}` : 'Resumen pausado: lo activa un admin'}</p>
        </div>
        <div class="conn-actions">
          ${tg.enabled ? '<span class="badge badge-ok">Activo</span>' : '<span class="badge">Pausado</span>'}
          <button class="btn btn-sm" type="button" data-tg-unlink>Desvincular</button>
        </div>
      </li>`;
  const unlinked = `
      <li class="mail-empty tg-steps" data-tg-unlinked>
        ${icon('i-info', 'icon icon-inline')}
        <div class="tg-steps-body">
          <span id="tg-steps">Todavía no vinculaste Telegram. Tocá «Vincular Telegram», después «Abrir Telegram» y en el chat del bot tocá <strong>Iniciar</strong>. Volvé acá y tocá «Ya lo inicié».</span>
          <div class="row tg-actions">
            <a class="btn btn-primary btn-sm" data-tg-open href="#" target="_blank" rel="noopener" hidden>${icon('i-send')}Abrir Telegram<span class="sr-only"> (se abre en otra pestaña)</span></a>
            <button class="btn btn-sm" type="button" data-tg-check hidden>Ya lo inicié</button>
          </div>
        </div>
      </li>`;
  return `
    <section class="acc-section" id="telegram" aria-labelledby="acc-telegram">
      <div class="acc-section-head">
        <div>
          <h3 class="acc-section-title" id="acc-telegram">Telegram</h3>
          <p class="cell-sub">Para recibir el resumen de la mañana. Los días y qué incluye los configura un admin.</p>
        </div>
        <span class="spacer"></span>
        ${tg.linked ? '' : `<button class="btn btn-primary btn-sm" type="button" data-tg-link aria-describedby="tg-steps">${icon('i-send')}Vincular Telegram</button>`}
      </div>
      <ul class="channel-list conn-list">${tg.linked ? linked : unlinked}</ul>
    </section>`;
}

/* ---------- Etiqueta de una cuenta ---------- */
let labelAccount = null;

function openLabelDialog(a, isNew = false) {
  const dialog = $('#label-dialog');
  if (!dialog) return;
  labelAccount = a;
  const form = dialog.querySelector('form');
  form.reset();
  dialog.querySelector('[data-label-error]').hidden = true;
  slot('label-account').textContent = isNew ? `Conectaste ${a.email}. Le puse la etiqueta «${a.label}»: cambiala si querés.` : a.email;
  form.name.value = a.label || '';
  const color = LABEL_COLORS[a.color] ? a.color : 'violet';
  slot('label-swatches').innerHTML = Object.entries(LABEL_COLORS).map(([key, name]) => `
    <label><input type="radio" name="color" value="${key}"${key === color ? ' checked' : ''}><span class="${lblClass(key)}">${name}</span></label>`).join('');
  labelPreview();
  dialog.showModal();
}

function labelPreview() {
  const form = $('[data-label-form]');
  const name = form.name.value.trim();
  slot('label-preview').innerHTML = name ? lblChip({ name, color: form.color.value }) : '<span class="lbl lbl-none">La de por defecto</span>';
}

/* ---------- Acciones ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target;

  const labelEdit = t.closest('[data-label-edit]');
  if (labelEdit) {
    const a = myAccounts.find((x) => x.provider === labelEdit.dataset.labelEdit && x.email === labelEdit.dataset.email);
    if (a) openLabelDialog(a);
    return;
  }

  const googleOff = t.closest('[data-google-disconnect]');
  if (googleOff) {
    const email = googleOff.dataset.googleDisconnect;
    const ok = await window.UI?.confirm({ title: `¿Desconectar ${email}?`, body: 'Vas a dejar de ver la agenda y los mails de esta cuenta hasta que la vuelvas a conectar. Su etiqueta se borra.', confirm: 'Desconectar', danger: true });
    if (!ok) return;
    try {
      await api(`/api/google/connect?email=${encodeURIComponent(email)}`, { method: 'DELETE' });
      toast(`${email} desconectada`);
      await rerender();
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
    return;
  }

  if (t.closest('[data-icloud-disconnect]')) {
    const ok = await window.UI?.confirm({ title: '¿Desconectar iCloud?', body: 'Se borran tu Apple ID y la contraseña de app guardados. Vas a dejar de ver tu calendario y tus mails de iCloud hasta que lo vuelvas a conectar.', confirm: 'Desconectar', danger: true });
    if (!ok) return;
    try {
      await api('/api/icloud', { method: 'DELETE' });
      toast('iCloud desconectado');
      await rerender();
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  }
});

document.addEventListener('input', (e) => { if (e.target.closest('[data-label-form]')) labelPreview(); });
document.addEventListener('change', (e) => { if (e.target.closest('[data-label-form]')) labelPreview(); });

document.addEventListener('submit', async (e) => {
  const labelForm = e.target.closest('[data-label-form]');
  if (labelForm) {
    e.preventDefault();
    const errBox = labelForm.querySelector('[data-label-error]');
    errBox.hidden = true;
    const data = { account: { provider: labelAccount.provider, email: labelAccount.email, label: labelForm.name.value, color: labelForm.color.value } };
    try {
      await api('/api/settings', { method: 'POST', data });
      labelForm.closest('dialog').close();
      toast(labelForm.name.value.trim() ? 'Etiqueta guardada' : 'Volvió a la etiqueta por defecto');
      await rerender();
    } catch (err) {
      errBox.querySelector('p').textContent = err.message;
      errBox.hidden = false;
    }
    return;
  }

  const icloudForm = e.target.closest('[data-icloud-form]');
  if (icloudForm) {
    if (e.defaultPrevented) return; // ui.js ya mostró los errores de los campos
    e.preventDefault();
    const errBox = icloudForm.querySelector('[data-icloud-error]');
    errBox.hidden = true;
    const btn = icloudForm.querySelector('[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Conectando…';
    try {
      await api('/api/icloud', { method: 'POST', data: { email: icloudForm.email.value, password: icloudForm.password.value } });
      icloudForm.reset();
      icloudForm.closest('dialog').close();
      toast('iCloud conectado. Ya actualicé tu resumen.');
      await rerender();
    } catch (err) {
      errBox.querySelector('p').textContent = err.message;
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Conectar';
    }
  }
});
