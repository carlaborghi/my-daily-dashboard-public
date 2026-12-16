/* Base común de todas las páginas: DOM, escape de texto, llamadas a la API y fechas. */
export const page = document.body.dataset.page;
export const toast = (msg, opts) => window.UI?.toast(msg, opts);
export const $ = (sel, root = document) => root.querySelector(sel);
export const slot = (name) => $(`[data-slot="${name}"]`);

// Todo texto que viene de afuera se escapa antes de ponerlo en el HTML
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const safeUrl = (u) => (/^https:\/\//.test(u || '') ? esc(u) : '#');
export const icon = (id, cls = 'icon') => `<svg class="${cls}"><use href="#${id}"/></svg>`;
export const NEW_TAB = ' target="_blank" rel="noopener"';
export const SR_NEW = '<span class="sr-only"> (se abre en otra pestaña)</span>';

/* ---------- API ---------- */
export async function api(path, { method = 'GET', data } = {}) {
  const res = await fetch(path, {
    method,
    headers: data ? { 'content-type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401 && page !== 'login') {
    location.href = 'login.html';
    throw new Error('Sesión vencida');
  }
  const json = await res.json().catch(() => ({}));
  if (res.status === 403 && json.mustChangePassword && page !== 'cambiar-clave') {
    location.href = 'cambiar-clave.html';
    throw new Error('Sesión vencida');
  }
  if (!res.ok) throw new Error(json.error || 'Algo salió mal. Probá de nuevo en un rato.');
  return json;
}

// Usuario que mira un admin (?id=); las reglas y ajustes se guardan para ese usuario
export const targetId = () => Number(new URLSearchParams(location.search).get('id')) || null;
export const forUser = (path) => (targetId() ? `${path}${path.includes('?') ? '&' : '?'}user=${targetId()}` : path);

/* ---------- Fechas ---------- */
export const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const DAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const ymdParts = (ymd) => ymd.split('-').map(Number);
export const dow = (ymd) => { const [y, m, d] = ymdParts(ymd); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
export const longDate = (ymd) => { const [, m, d] = ymdParts(ymd); return `${DAYS[dow(ymd)]} ${d} de ${MONTHS[m - 1]}`; };
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const ddmm = (ymd) => { const [, m, d] = ymdParts(ymd); return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
export const hhmm = (iso) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
export const num = (n) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const localYmd = (date) => date.toLocaleDateString('en-CA');
export const mondayOf = (ymd) => {
  const [y, m, d] = ymdParts(ymd);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(d - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
};
export const addDays = (ymd, n) => {
  const [y, m, d] = ymdParts(ymd);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/* ---------- Usuarios ---------- */
export const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
export const roleBadge = (role) => (role === 'admin' ? '<span class="badge badge-brand">Admin</span>' : '<span class="badge">Usuario</span>');

export function lastLogin(iso) {
  if (!iso) return 'Nunca';
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return `Hoy ${hhmm(iso)}`;
  if (days === 1) return `Ayer ${hhmm(iso)}`;
  return d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
