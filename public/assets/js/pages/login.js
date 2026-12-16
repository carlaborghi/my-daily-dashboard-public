/* Login con mail y contraseña. */
import { $, api } from '../core.js';

export function setup() {
  const form = $('[data-login-form]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.email.value || !form.password.value) return; // ui.js ya muestra el error
    const errBox = $('[data-login-error]');
    errBox.hidden = true;
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const r = await api('/api/login', { method: 'POST', data: { email: form.email.value, password: form.password.value } });
      location.href = r.mustChangePassword ? 'cambiar-clave.html' : 'index.html';
    } catch (err) {
      // Muestra el motivo que manda el servidor (contraseña incorrecta, demasiados intentos, etc.)
      errBox.querySelector('p').textContent = /correctos/.test(err.message) ? 'El mail o la contraseña no son correctos. Revisalos y probá de nuevo.' : err.message;
      errBox.hidden = false;
      form.password.select();
    } finally {
      btn.disabled = false;
    }
  });
}
