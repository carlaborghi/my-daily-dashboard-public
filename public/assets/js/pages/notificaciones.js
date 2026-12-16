/* Admin › un usuario › Notificaciones: su resumen por Telegram (días, contenido, semanal, prueba y vista previa). El vínculo está en Conexiones. */
import { $, slot, esc, toast, api, forUser, targetId, hhmm } from '../core.js';
import { loadViewed } from '../user-admin.js';
import '../telegram.js';

// El mensaje viene en HTML de Telegram (solo <b>, el resto escapado): se pasa a texto y se vuelve a escapar acá.
const tgText = (t) => {
  const plain = t.replace(/<b>/g, '\u0001').replace(/<\/b>/g, '\u0002').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return esc(plain).replace(/\u0001/g, '<strong>').replace(/\u0002/g, '</strong>');
};

function lastSendText(last) {
  if (!last) return 'Todavía no se mandó ninguno.';
  const d = new Date(last.at);
  const when = `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${hhmm(last.at)}`;
  return last.ok ? `Último envío: ${when} · Enviado` : `Último envío: ${when} · Falló: ${last.error || 'sin detalle'}`;
}

export async function render() {
  const [, s] = await Promise.all([loadViewed('notificaciones'), api(forUser('/api/settings'))]);
  const tg = s.telegram;
  const form = $('[data-tg-form]');
  form.enabled.checked = tg.enabled;
  form.querySelector(`input[name="days"][value="${tg.days === 'weekdays' ? 'weekdays' : 'all'}"]`).checked = true;
  form.querySelectorAll('input[name="include"]').forEach((i) => { i.checked = tg.include.includes(i.value); });
  form.weekly.checked = tg.weekly !== false;
  slot('tg-badge').innerHTML = !tg.linked ? '<span class="badge">Sin vincular</span>' : tg.enabled ? '<span class="badge badge-ok">Activo</span>' : '<span class="badge">Inactivo</span>';
  slot('tg-sub').textContent = tg.linked ? `Vinculado${tg.chatName ? ` con ${tg.chatName}` : ''}` : 'Resumen de la mañana con el bot del dashboard';
  // El vínculo se maneja en Conexiones: acá solo se avisa si falta
  $('[data-tg-where]').hidden = tg.linked;
  $('[data-tg-conn]').href = `conexiones.html?id=${targetId()}#telegram`;
  const last = slot('tg-last');
  last.textContent = lastSendText(tg.lastSend);
  last.classList.toggle('tg-last-bad', Boolean(tg.lastSend && !tg.lastSend.ok));
  slot('tg-preview').innerHTML = tg.preview ? tgText(tg.preview) : '<p class="muted">Todavía no hay un resumen armado para este usuario.</p>';
  // El semanal (solo los lunes) se ve arriba del diario mientras esté tildado
  const weekly = slot('tg-weekly-preview');
  weekly.innerHTML = tg.weeklyPreview ? `<p class="cell-sub">Solo los lunes</p>${tgText(tg.weeklyPreview)}` : '';
  const paintWeekly = () => { weekly.hidden = !form.weekly.checked || !tg.weeklyPreview; };
  paintWeekly();
  form.weekly.onchange = paintWeekly;
}

document.addEventListener('submit', async (e) => {
  const tgForm = e.target.closest('[data-tg-form]');
  if (!tgForm) return;
  if (e.defaultPrevented) return; // ui.js ya marcó los errores
  e.preventDefault();
  const telegram = {
    enabled: tgForm.enabled.checked,
    days: tgForm.querySelector('input[name="days"]:checked').value,
    include: [...tgForm.querySelectorAll('input[name="include"]:checked')].map((i) => i.value),
    weekly: tgForm.weekly.checked,
  };
  try {
    await api(forUser('/api/settings'), { method: 'POST', data: { telegram } });
    toast(telegram.enabled ? 'Listo: mañana le llega el resumen por Telegram' : 'Preferencias guardadas');
    await render();
  } catch (err) {
    toast(err.message, { type: 'error' });
  }
});
