/* Sesión y arranque de cada página: usuario conectado, menú de perfil, salir, actualizar y el aviso de error al cargar. */
import { $, slot, esc, icon, toast, api, initials, roleBadge } from './core.js';

export let me = null; // usuario conectado
let currentRender = null; // cómo se pinta la página actual

async function setupMenu() {
  try {
    ({ user: me } = await api('/api/login'));
  } catch {
    return;
  }
  const who = slot('who');
  if (who) who.innerHTML = `<p class="cell-main">${esc(me.name)}</p><p class="cell-sub">${esc(me.email)}</p>${roleBadge(me.role)}`;
  const avatar = $('.menu .avatar');
  if (avatar) avatar.textContent = initials(me.name);
  if (me.role === 'admin') document.querySelectorAll('[data-admin-only]').forEach((el) => { el.hidden = false; });
}

// Vuelve a pintar la página actual; si falla, muestra el error arriba con «Reintentar»
export async function rerender() {
  if (!currentRender) return;
  try {
    await currentRender();
  } catch (err) {
    if (err.message === 'Sesión vencida') return;
    const box = slot('notice');
    if (box) box.innerHTML = `<div class="banner banner-bad" role="alert">${icon('i-alert')}<p>${esc(err.message)} <button class="btn-link" type="button" data-refresh>Reintentar</button></p></div>`;
  }
}

// Arranca la página: las de login solo preparan su formulario; las demás cargan el menú y se pintan
export function start(mod) {
  if (mod.setup) return mod.setup();
  currentRender = mod.render || null;
  return setupMenu().then(rerender);
}

document.addEventListener('click', async (e) => {
  const t = e.target;

  const refresh = t.closest('[data-refresh]');
  if (refresh) {
    refresh.disabled = true;
    refresh.setAttribute('aria-busy', 'true');
    toast('Actualizando tus fuentes…');
    try {
      await api('/api/refresh', { method: 'POST' });
      toast('Resumen actualizado');
      await rerender();
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      refresh.disabled = false;
      refresh.removeAttribute('aria-busy');
    }
    return;
  }

  if (t.closest('[data-logout-all]')) {
    try {
      await api('/api/login?todas=1', { method: 'DELETE' });
      location.href = 'login.html';
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
    return;
  }

  if (t.closest('[data-logout]')) {
    await api('/api/login', { method: 'DELETE' }).catch(() => {});
    location.href = 'login.html';
    return;
  }

  // Botones que solo muestran un aviso
  const demo = t.closest('[data-toast]:not([data-confirm])');
  if (demo) toast(demo.dataset.toast);
});
