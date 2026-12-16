/* Admin mirando un usuario (Conexiones y Notificaciones): encabezado, editar, restablecer contraseña y desactivar. */
import { $, slot, esc, icon, toast, api, targetId, roleBadge, lastLogin } from './core.js';
import { me, rerender } from './session.js';

export let viewed = null; // usuario que se está mirando o editando

function userHead(u, current) {
  const tab = (k, href, label) => `<a href="${href}?id=${u.id}"${current === k ? ' aria-current="page"' : ''}>${label}</a>`;
  const status = !u.active ? '<span class="badge badge-bad">Desactivado</span>' : '';
  slot('user-head').innerHTML = `<div class="user-head">
    <a class="back-link" href="usuarios.html">${icon('i-back')}Usuarios</a>
    <div class="page-header">
      <div>
        <h1>${esc(u.name)} ${roleBadge(u.role)} ${status}</h1>
        <p class="muted">${esc(u.email)} · Último ingreso: ${esc(lastLogin(u.lastLoginAt))}</p>
      </div>
      <span class="spacer"></span>
      <button class="btn" type="button" data-edit-user>${icon('i-edit')}Editar usuario</button>
    </div>
    <nav class="subtabs" aria-label="Configuración de ${esc(u.name)}">
      ${tab('conexiones', 'conexiones.html', 'Conexiones')}
      ${tab('notificaciones', 'notificaciones.html', 'Notificaciones')}
    </nav>
  </div>`;
  document.title = `${u.name} · My Daily Dashboard`;
}

export async function loadViewed(current) {
  if (!targetId()) { location.replace('usuarios.html'); throw new Error('Sesión vencida'); }
  ({ user: viewed } = await api(`/api/users?id=${targetId()}`));
  userHead(viewed, current);
}

function openEditUser() {
  const dlg = $('#edit-user');
  const form = dlg.querySelector('form');
  form.name.value = viewed.name;
  form.email.value = viewed.email;
  form.querySelectorAll('input[name="role"]').forEach((r) => { r.checked = r.value === viewed.role; });
  const self = viewed.id === me?.id;
  // Para no quedarse sin admin: nadie se saca el rol ni se desactiva a sí mismo
  form.querySelectorAll('input[name="role"]').forEach((r) => { r.disabled = self; });
  const activeBtn = form.querySelector('[data-user-active]');
  activeBtn.hidden = self;
  activeBtn.textContent = viewed.active ? 'Desactivar' : 'Reactivar';
  activeBtn.classList.toggle('btn-danger', viewed.active);
  form.querySelector('[data-form-error]').hidden = true;
  dlg.showModal();
}

const patchUser = (id, data) => api(`/api/users?id=${id}`, { method: 'PATCH', data });

function showTempPassword(name, password) {
  slot('temp-pass-for').textContent = `Pasale esta contraseña a ${name}.`;
  slot('temp-pass').textContent = password;
  $('#temp-pass').showModal();
}

document.addEventListener('click', async (e) => {
  const t = e.target;

  if (t.closest('[data-edit-user]')) { openEditUser(); return; }

  if (t.closest('[data-user-reset]')) {
    const ok = await window.UI?.confirm({ title: `¿Restablecer la contraseña de ${viewed.name}?`, body: 'Su contraseña actual deja de funcionar. Te muestro una temporal para que se la pases.', confirm: 'Restablecer' });
    if (!ok) return;
    try {
      const { password } = await patchUser(viewed.id, { reset: true });
      $('#edit-user').close();
      showTempPassword(viewed.name, password);
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
    return;
  }

  if (t.closest('[data-user-active]')) {
    const activate = !viewed.active;
    if (!activate) {
      const ok = await window.UI?.confirm({ title: `¿Desactivar a ${viewed.name}?`, body: 'No va a poder entrar y el agente deja de armarle el resumen. Podés reactivarlo cuando quieras.', confirm: 'Desactivar', danger: true });
      if (!ok) return;
    }
    try {
      await patchUser(viewed.id, { active: activate });
      $('#edit-user').close();
      const id = viewed.id;
      toast(activate ? `Reactivaste a ${viewed.name}` : `Desactivaste a ${viewed.name}`, activate ? {} : {
        action: 'Deshacer',
        onAction: async () => { await patchUser(id, { active: true }).catch((err) => toast(err.message, { type: 'error' })); await rerender(); },
      });
      await rerender();
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
    return;
  }

  if (t.closest('[data-copy-pass]')) {
    try {
      await navigator.clipboard.writeText(slot('temp-pass').textContent);
      toast('Contraseña copiada');
    } catch {
      toast('No se pudo copiar: seleccionala y copiala a mano.', { type: 'error' });
    }
  }
});

document.addEventListener('submit', async (e) => {
  const editUser = e.target.closest('[data-user-edit]');
  if (!editUser) return;
  if (e.defaultPrevented) return;
  e.preventDefault();
  const errBox = editUser.querySelector('[data-form-error]');
  errBox.hidden = true;
  const data = { name: editUser.name.value, email: editUser.email.value };
  if (viewed.id !== me?.id) data.role = editUser.role.value;
  try {
    await patchUser(viewed.id, data);
    editUser.closest('dialog').close();
    toast('Cambios guardados');
    await rerender();
  } catch (err) {
    errBox.querySelector('p').textContent = err.message;
    errBox.hidden = false;
  }
});
