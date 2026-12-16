/* My Daily Dashboard: punto de entrada. Carga solo el módulo de la página actual (assets/js/pages/).
   Las piezas comunes están en assets/js/: core (API, escape, fechas), pieces (Hoy y Semana),
   session (menú, salir, actualizar), telegram y user-admin (admin mirando un usuario). */
import { page, slot, icon } from './js/core.js';
import { start } from './js/session.js';

const PAGES = {
  index: () => import('./js/pages/hoy.js'),
  semana: () => import('./js/pages/semana.js'),
  ajustes: () => import('./js/pages/ajustes.js'),
  conexiones: () => import('./js/pages/conexiones.js'),
  notificaciones: () => import('./js/pages/notificaciones.js'),
  usuarios: () => import('./js/pages/usuarios.js'),
  login: () => import('./js/pages/login.js'),
  'cambiar-clave': () => import('./js/pages/cambiar-clave.js'),
};

// Privacidad no carga nada: es pública y no tiene menú
PAGES[page]?.().then(start).catch(() => {
  // Si no carga el módulo de la página (sin conexión, deploy a mitad de camino), avisar en vez de quedar en blanco
  const box = slot('notice');
  if (box) box.innerHTML = `<div class="banner banner-bad" role="alert">${icon('i-alert')}<p>No se pudo cargar la página. Recargala en un rato.</p></div>`;
  else window.UI?.toast('No se pudo cargar la página. Recargala en un rato.', { type: 'error' });
});
