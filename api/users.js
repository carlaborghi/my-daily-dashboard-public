// Pantalla Usuarios (solo admin): listar, crear, editar, restablecer contraseña y desactivar.
// Todo en un archivo porque el plan Hobby de Vercel permite hasta 12 funciones.
import { listUsers, getUserById, getUserByEmail, createUser, updateUser } from '../lib/db.js';
import { hashPassword, tempPassword, MIN_LENGTH, MAX_LENGTH } from '../lib/password.js';
import { validateUserInput, adminUser } from '../lib/users.js';
import { guard, json, body } from '../lib/http.js';

const idParam = (request) => {
  const id = Number(new URL(request.url).searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

// Lista de usuarios, o uno solo con ?id=
export const GET = guard(async (request) => {
  const id = idParam(request);
  const users = (await listUsers()).map(adminUser);
  if (!id) return json({ users });
  const user = users.find((u) => u.id === id);
  return user ? json({ user }) : json({ error: 'Ese usuario no existe.' }, 404);
}, { admin: true });

// Alta: nombre, mail, rol y contraseña temporal (la cambia en su primer ingreso).
export const POST = guard(async (request) => {
  const input = await body(request);
  const { fields, error } = validateUserInput(input);
  if (error) return json({ error }, 400);
  if (typeof input.password !== 'string' || input.password.length < MIN_LENGTH || input.password.length > MAX_LENGTH) return json({ error: `La contraseña temporal tiene que tener entre ${MIN_LENGTH} y ${MAX_LENGTH} caracteres.` }, 400);
  if (await getUserByEmail(fields.email)) return json({ error: 'Ya hay un usuario con ese mail.' }, 409);
  const user = await createUser({ ...fields, password_hash: await hashPassword(input.password), must_change_password: true });
  return json({ user: adminUser(user) }, 201);
}, { admin: true });

// Edición (?id=): nombre, mail, rol, activo; o { reset: true } para generar una contraseña temporal nueva.
export const PATCH = guard(async (request, me) => {
  const id = idParam(request);
  const target = id && (await getUserById(id));
  if (!target) return json({ error: 'Ese usuario no existe.' }, 404);
  const input = await body(request);

  if (input.reset) {
    const password = tempPassword();
    await updateUser(id, { password_hash: await hashPassword(password), must_change_password: true, failed_logins: 0, locked_until: null, session_version: (target.session_version ?? 0) + 1 });
    return json({ password }); // se muestra una sola vez al admin para que se la pase
  }

  const { fields, error } = validateUserInput(input, { partial: true });
  if (error) return json({ error }, 400);
  // Para no quedarse sin admin: nadie se puede sacar el rol ni desactivarse a sí mismo
  if (id === me.id && ((fields.role && fields.role !== 'admin') || fields.active === false)) {
    return json({ error: 'No podés quitarte el rol de admin ni desactivar tu propia cuenta.' }, 400);
  }
  if (fields.email && fields.email !== target.email) {
    const other = await getUserByEmail(fields.email);
    if (other && other.id !== id) return json({ error: 'Ya hay un usuario con ese mail.' }, 409);
  }
  // Al desactivar, se cierran sus sesiones: si después lo reactivan, tiene que volver a ingresar
  const extra = fields.active === false ? { session_version: (target.session_version ?? 0) + 1 } : {};
  if (Object.keys(fields).length) await updateUser(id, { ...fields, ...extra });
  return json({ user: adminUser({ ...target, ...fields }) });
}, { admin: true });
