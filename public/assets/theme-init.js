/* Aplica el tema guardado ANTES de pintar la página (evita el parpadeo).
   Cargar en <head>, sin defer, antes de los CSS. */
(() => {
  try {
    const saved = localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark') document.documentElement.dataset.theme = saved;
  } catch (_) { /* sin localStorage: sigue al dispositivo */ }
})();
