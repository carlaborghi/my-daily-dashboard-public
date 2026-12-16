/* Telegram: vincular, comprobar, desvincular (Ajustes y Conexiones) y mandar una prueba (Notificaciones). */
import { $, page, toast, api, forUser } from './core.js';
import { rerender } from './session.js';

// Admin › Conexiones: estado del vínculo y botones de vincular / desvincular
export function paintTelegramLink(tg) {
  $('[data-tg-unlinked]').hidden = tg.linked;
  $('[data-tg-linked]').hidden = !tg.linked;
  $('[data-tg-open]').hidden = true;
  $('[data-tg-check]').hidden = true;
  $('[data-tg-link]').hidden = false;
}

const telegramAction = (action) => api(forUser('/api/settings'), { method: 'POST', data: { telegramAction: action } });

document.addEventListener('click', async (e) => {
  const t = e.target;

  const tgButton = t.closest('[data-tg-test], [data-tg-link], [data-tg-check]');
  if (tgButton) {
    tgButton.disabled = true;
    try {
      if (tgButton.matches('[data-tg-test]')) {
        const include = [...$('[data-tg-form]').querySelectorAll('input[name="include"]:checked')].map((i) => i.value);
        const weekly = $('[data-tg-form]').weekly.checked;
        await api(forUser('/api/settings'), { method: 'POST', data: { telegramAction: 'test', include, weekly } });
        toast('Te mandé el resumen de hoy. Llega en unos segundos.');
      } else if (tgButton.matches('[data-tg-link]')) {
        const { url } = await telegramAction('link');
        const open = $('[data-tg-open]');
        open.href = /^https:\/\/t\.me\//.test(url) ? url : '#';
        open.hidden = false;
        $('[data-tg-check]').hidden = false;
        tgButton.hidden = true;
        open.focus();
      } else {
        await telegramAction('check');
        toast('Telegram vinculado. Te mandé un mensaje de bienvenida.');
        await rerender();
      }
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      tgButton.disabled = false;
    }
    return;
  }

  if (t.closest('[data-tg-unlink]')) {
    const mine = page === 'ajustes';
    const ok = await window.UI?.confirm({ title: '¿Desvincular Telegram?', body: mine ? 'Deja de llegarte el resumen de la mañana hasta que lo vuelvas a vincular.' : 'Deja de llegarle el resumen de la mañana hasta que lo vuelva a vincular.', confirm: 'Desvincular', danger: true });
    if (!ok) return;
    try {
      await telegramAction('unlink');
      toast('Telegram desvinculado');
      await rerender();
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  }
});
