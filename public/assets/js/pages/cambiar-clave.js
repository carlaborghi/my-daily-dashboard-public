/* Cambiar la contraseña (obligatorio después de una temporal). */
import { $, api } from '../core.js';

export function setup() {
  const form = $('[data-password-form]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = form.querySelector('[data-form-error]');
    errBox.hidden = true;
    if (!form.current.value || form.password.value.length < 10) return; // ui.js ya muestra el error
    const repeatErr = $('#cp-repeat-err');
    if (form.password.value !== form.repeat.value) {
      repeatErr.hidden = false;
      form.repeat.setAttribute('aria-invalid', 'true');
      form.repeat.focus();
      return;
    }
    repeatErr.hidden = true;
    form.repeat.removeAttribute('aria-invalid');
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      await api('/api/login', { method: 'PATCH', data: { current: form.current.value, password: form.password.value } });
      location.href = 'index.html';
    } catch (err) {
      errBox.querySelector('p').textContent = err.message;
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });
}
