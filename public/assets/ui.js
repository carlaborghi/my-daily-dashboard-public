/* =========================================================
   ui.js — Diseño estándar. Sin dependencias, compatible con CSP.
   Cargar con <script src="assets/ui.js" defer></script>

   API:
     UI.toast('Guardado')
     UI.toast('Eliminado', { action: 'Deshacer', onAction: fn })
     UI.toast('No se pudo guardar', { type: 'error' })
     await UI.confirm({ title, body, confirm: 'Eliminar', danger: true })  -> true/false
     UI.setTheme('dark' | 'light'), UI.getTheme()
     UI.validate(container)  -> true/false (muestra errores accesibles)

   Atributos declarativos (no hace falta JS propio):
     [data-theme-toggle]            switch claro/oscuro (role="switch")
     [data-open="dialogId"]         abre un <dialog>; [data-close] lo cierra
     form[data-validate]            valida al enviar; data-success-toast="Texto"
     [data-confirm="Título"]        pide confirmación; data-confirm-body, data-confirm-label,
                                    data-danger, data-remove="tr" (oculta + toast con Deshacer),
                                    data-toast="Texto del toast". Emite el evento "ui:confirmed".
     .pills                         grupo de filtros con aria-pressed (emite "ui:filter")
     form[data-wizard]              pasos <fieldset data-step="1..n">, [data-step="done"],
                                    [data-prev], [data-next], .stepper li, [data-summary]
     [data-toggle-password="inputId"] muestra/oculta una contraseña
     [data-value="60%"]             setea --value (barras, progreso) sin style inline
   ========================================================= */
(() => {
  const root = document.documentElement;

  /* ---------- Toasts ---------- */
  const ICONS = {
    ok: '<path d="M20 6 9 17l-5-5"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
  };

  function toastRegion() {
    let el = document.querySelector('.toasts');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toasts';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.append(el);
    }
    return el;
  }

  function toast(message, { type = 'ok', action, onAction, duration = 5000 } = {}) {
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' is-error' : '');
    el.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[type] || ICONS.ok}</svg><p></p>`;
    el.querySelector('p').textContent = message;

    const close = () => {
      el.classList.add('is-leaving');
      el.addEventListener('animationend', () => el.remove(), { once: true });
      setTimeout(() => el.remove(), 400);
    };

    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-link';
      btn.textContent = action;
      btn.addEventListener('click', () => { onAction?.(); close(); });
      el.append(btn);
    }

    toastRegion().append(el);
    // Con acción se da más tiempo (WCAG 2.2.1: tiempo suficiente)
    let timer = setTimeout(close, action ? Math.max(duration, 8000) : duration);
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', () => { timer = setTimeout(close, 2500); });
    return close;
  }

  /* ---------- Confirmación (reemplaza confirm()) ---------- */
  function confirmDialog({ title, body = '', confirm = 'Confirmar', cancel = 'Cancelar', danger = false }) {
    return new Promise((resolve) => {
      const id = 'ui-confirm-' + Math.random().toString(36).slice(2, 8);
      const dlg = document.createElement('dialog');
      dlg.className = 'dialog';
      dlg.setAttribute('aria-labelledby', id);
      dlg.innerHTML = `
        <form method="dialog">
          <div class="dialog-body">
            <h2 class="dialog-title" id="${id}"></h2>
            <p class="muted"></p>
          </div>
          <div class="dialog-actions">
            <button class="btn" value="cancel" type="submit"></button>
            <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" value="ok" type="submit"></button>
          </div>
        </form>`;
      dlg.querySelector('h2').textContent = title;
      const p = dlg.querySelector('p');
      if (body) p.textContent = body; else p.remove();
      const [btnCancel, btnOk] = dlg.querySelectorAll('button');
      btnCancel.textContent = cancel;
      btnOk.textContent = confirm;

      dlg.addEventListener('close', () => { resolve(dlg.returnValue === 'ok'); dlg.remove(); });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); });
      document.body.append(dlg);
      dlg.showModal();
      btnCancel.focus(); // foco en la opción segura
    });
  }

  /* ---------- Tema claro/oscuro ----------
     Sin elección guardada sigue al dispositivo; al tocar el switch se guarda.
     theme-init.js aplica la elección antes de pintar (sin parpadeo). */
  const media = matchMedia('(prefers-color-scheme: dark)');
  const getTheme = () => root.dataset.theme || (media.matches ? 'dark' : 'light');

  function syncTheme() {
    const dark = getTheme() === 'dark';
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.setAttribute('aria-checked', String(dark)));
    // La barra del navegador en mobile acompaña el tema elegido
    const bg = getComputedStyle(document.body).backgroundColor;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = bg; });
  }

  function setTheme(theme) {
    root.dataset.theme = theme;
    try { localStorage.setItem('theme', theme); } catch (_) { /* modo privado */ }
    syncTheme();
  }

  media.addEventListener('change', syncTheme);
  // Otras pestañas de la misma app quedan sincronizadas
  window.addEventListener('storage', (e) => {
    if (e.key === 'theme' && (e.newValue === 'light' || e.newValue === 'dark')) {
      root.dataset.theme = e.newValue;
      syncTheme();
    }
  });

  /* ---------- Validación accesible ----------
     Usa la validación nativa (required, type, pattern, min...).
     El mensaje de error es el elemento cuyo id termina en "-err" dentro de aria-describedby. */
  function errorFor(control) {
    const ids = (control.getAttribute('aria-describedby') || '').split(/\s+/);
    const errId = ids.find((id) => id.endsWith('-err'));
    return errId ? document.getElementById(errId) : null;
  }

  function validate(container) {
    let firstInvalid = null;
    container.querySelectorAll('input, select, textarea').forEach((control) => {
      if (control.disabled || control.closest('[hidden]')) return;
      const ok = control.checkValidity();
      if (ok) control.removeAttribute('aria-invalid'); else control.setAttribute('aria-invalid', 'true');
      const err = errorFor(control);
      if (err) err.hidden = ok;
      if (!ok && !firstInvalid) firstInvalid = control;
    });
    firstInvalid?.focus();
    return !firstInvalid;
  }

  // Al corregir un campo se limpia su error
  document.addEventListener('input', (e) => {
    const c = e.target;
    if (c.getAttribute?.('aria-invalid') === 'true' && c.checkValidity()) {
      c.removeAttribute('aria-invalid');
      const err = errorFor(c);
      if (err) err.hidden = true;
    }
  });

  /* ---------- Wizard ---------- */
  function initWizard(form) {
    const steps = [...form.querySelectorAll('[data-step]')];
    const numbered = steps.filter((s) => s.dataset.step !== 'done');
    const stepper = [...(form.closest('main') || document).querySelectorAll('.stepper li')];
    const prev = form.querySelector('[data-prev]');
    const next = form.querySelector('[data-next]');
    const nextLabel = next.querySelector('[data-label]') || next.firstChild;
    const nextText = nextLabel.textContent;
    let current = 1;

    function fillSummary() {
      const dl = form.querySelector('[data-summary]');
      if (!dl) return;
      const rows = [...form.querySelectorAll('[data-summary-label]')].map((c) => {
        let value = c.value;
        if (c.type === 'checkbox') value = c.checked ? 'Sí' : 'No';
        if (c.type === 'radio') {
          if (!c.checked) return null;
        }
        return [c.dataset.summaryLabel, value];
      }).filter(Boolean);
      dl.replaceChildren(...rows.map(([k, v]) => {
        const div = document.createElement('div');
        const dt = document.createElement('dt'); dt.textContent = k;
        const dd = document.createElement('dd'); dd.textContent = v || '—';
        div.append(dt, dd);
        return div;
      }));
    }

    function show(n) {
      current = n;
      steps.forEach((s) => { s.hidden = s.dataset.step !== String(n); });
      stepper.forEach((li, i) => {
        li.classList.toggle('done', n === 'done' || i + 1 < n);
        if (i + 1 === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      });
      const last = n === numbered.length;
      prev.hidden = n === 1 || n === 'done';
      next.hidden = n === 'done';
      nextLabel.textContent = last ? (next.dataset.finalLabel || 'Confirmar') : nextText;
      if (last) fillSummary();
      const heading = form.querySelector(`[data-step="${n}"] legend, [data-step="${n}"] h2`);
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const step = steps.find((s) => s.dataset.step === String(current));
      if (!validate(step)) return;
      if (current === numbered.length) {
        form.dispatchEvent(new CustomEvent('ui:submit', { bubbles: true }));
        show('done');
        if (form.dataset.successToast) toast(form.dataset.successToast);
      } else {
        show(current + 1);
      }
    });
    prev.addEventListener('click', () => show(current - 1));
    show(1);
  }

  /* ---------- Delegación de eventos ---------- */
  document.addEventListener('click', async (e) => {
    const t = e.target;

    if (t.closest('[data-theme-toggle]')) {
      setTheme(getTheme() === 'dark' ? 'light' : 'dark');
      return;
    }

    const opener = t.closest('[data-open]');
    if (opener) {
      const dlg = document.getElementById(opener.dataset.open);
      if (dlg?.showModal) {
        e.preventDefault();
        dlg.showModal();
        dlg.querySelector('[autofocus], input, select, textarea')?.focus();
      }
      return;
    }

    if (t.closest('[data-close]')) {
      t.closest('dialog')?.close('cancel');
      return;
    }

    // Cerrar un <dialog> tocando el fondo
    if (t instanceof HTMLDialogElement && t.open) { t.close('cancel'); return; }

    const confirmer = t.closest('[data-confirm]');
    if (confirmer) {
      e.preventDefault();
      const d = confirmer.dataset;
      const yes = await confirmDialog({
        title: d.confirm,
        body: d.confirmBody || '',
        confirm: d.confirmLabel || 'Confirmar',
        danger: 'danger' in d,
      });
      if (!yes) return;
      confirmer.dispatchEvent(new CustomEvent('ui:confirmed', { bubbles: true }));
      if (d.remove) {
        const target = confirmer.closest(d.remove);
        if (target) {
          target.hidden = true;
          toast(d.toast || 'Listo', { action: 'Deshacer', onAction: () => { target.hidden = false; } });
        }
      } else if (d.toast) {
        toast(d.toast);
      }
      return;
    }

    const eye = t.closest('[data-toggle-password]');
    if (eye) {
      const input = document.getElementById(eye.dataset.togglePassword);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.setAttribute('aria-pressed', String(show));
      eye.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
      eye.querySelector('use')?.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
      return;
    }

    const pill = t.closest('.pills .pill');
    if (pill) {
      const group = pill.closest('.pills');
      group.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', String(p === pill)));
      group.dispatchEvent(new CustomEvent('ui:filter', { bubbles: true, detail: { value: pill.dataset.filter || pill.textContent.trim() } }));
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form.matches('form[data-validate]')) return;
    if (!validate(form)) { e.preventDefault(); return; }
    if (form.method === 'dialog' || form.dataset.successToast) {
      if (form.dataset.successToast) {
        const msg = form.dataset.successToast;
        setTimeout(() => { form.reset(); toast(msg); }, 0);
      }
    }
  }, true);

  /* ---------- Inicio ---------- */
  function applyValues(scope = document) {
    scope.querySelectorAll('[data-value]').forEach((el) => el.style.setProperty('--value', el.dataset.value));
  }

  function init() {
    applyValues();
    syncTheme();
    document.querySelectorAll('form[data-wizard]').forEach(initWizard);
  }

  window.UI = { toast, confirm: confirmDialog, setTheme, getTheme, validate, applyValues };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
