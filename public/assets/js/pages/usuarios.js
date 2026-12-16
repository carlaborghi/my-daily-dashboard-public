/* Admin › Usuarios: la lista y el alta de usuarios. */
import { slot, esc, icon, toast, api, roleBadge, lastLogin } from '../core.js';
import { me, rerender } from '../session.js';

const connPill = (on, label) => `<span class="conn-pill${on ? ' on' : ''}">${icon(on ? 'i-check' : 'i-x')}${label}<span class="sr-only">${on ? ' conectado' : ' sin conectar'}</span></span>`;

export async function render() {
  const { users } = await api('/api/users');
  slot('users').innerHTML = `<div class="table-wrap"><table class="table stack-mobile">
    <thead><tr><th>Usuario</th><th>Rol</th><th>Cuentas</th><th>Último ingreso</th><th><span class="sr-only">Acciones</span></th></tr></thead>
    <tbody>${users.map((u) => {
      const login = !u.active ? '<span class="badge badge-bad">Desactivado</span>'
        : !u.lastLoginAt ? '<span class="badge badge-warn">Todavía no entró</span>'
        : esc(lastLogin(u.lastLoginAt));
      return `
      <tr${u.active ? '' : ' class="user-off"'}>
        <td data-mobile="main"><div class="cell-main">${esc(u.name)}${u.id === me?.id ? ' <span class="cell-sub">(vos)</span>' : ''}</div><div class="cell-sub">${esc(u.email)}</div></td>
        <td data-mobile="amount">${roleBadge(u.role)}</td>
        <td data-mobile="meta" data-label="Cuentas"><span class="conn-pills">${connPill(u.connections.includes('google'), 'Google')}${connPill(u.connections.includes('icloud'), 'iCloud')}${connPill(u.connections.includes('telegram'), 'Telegram')}</span></td>
        <td data-mobile="meta" data-label="Último ingreso">${login}</td>
        <td data-mobile="end" class="num"><a class="btn btn-sm" href="conexiones.html?id=${u.id}">Configurar${icon('i-arrow')}<span class="sr-only"> a ${esc(u.name)}</span></a></td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

document.addEventListener('submit', async (e) => {
  const newUser = e.target.closest('[data-user-new]');
  if (!newUser) return;
  if (e.defaultPrevented) return; // ui.js ya mostró los errores de los campos
  e.preventDefault();
  const errBox = newUser.querySelector('[data-form-error]');
  errBox.hidden = true;
  const data = { name: newUser.name.value, email: newUser.email.value, role: newUser.role.value, password: newUser.password.value };
  try {
    const { user } = await api('/api/users', { method: 'POST', data });
    newUser.reset();
    newUser.closest('dialog').close();
    toast(`Creaste a ${user.name}. Pasale su mail y la contraseña temporal.`);
    await rerender();
  } catch (err) {
    errBox.querySelector('p').textContent = err.message;
    errBox.hidden = false;
  }
});
