// iCloud: POST conecta (Apple ID + contraseña de app) y DELETE desconecta.
// Van en un solo archivo porque el plan Hobby de Vercel permite hasta 12 funciones.
import { saveConnection, deleteConnection, listAccounts } from '../lib/db.js';
import { verifyIcloud } from '../lib/icloud.js';
import { refreshDigest } from '../lib/refresh.js';
import { guard, json, body } from '../lib/http.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Conecta iCloud: prueba el Apple ID y la contraseña de app, los guarda cifrados y arma un resumen nuevo.
export const POST = guard(async (request, user) => {
  const { email: rawEmail, password: rawPassword } = await body(request);
  const email = String(rawEmail || '').trim().toLowerCase();
  const password = String(rawPassword || '').replace(/\s+/g, '');
  if (!EMAIL.test(email)) return json({ error: 'Ingresá tu Apple ID (el mail con el que entrás a iCloud).' }, 400);
  if (!password) return json({ error: 'Ingresá la contraseña de app.' }, 400);
  try {
    await verifyIcloud({ email, password });
  } catch (err) {
    return json({ error: err.message }, 400);
  }
  // iCloud admite una sola cuenta: si conecta otro Apple ID, reemplaza al anterior
  const [current] = await listAccounts(user.id).then((all) => all.filter((a) => a.provider === 'icloud'));
  if (current && current.email !== email) await deleteConnection(user.id, 'icloud');
  await saveConnection(user.id, 'icloud', { email, refreshToken: password });
  await refreshDigest(user.id).catch((err) => console.error(err)); // primer resumen con iCloud
  return json({ ok: true, email });
});

// Desconecta iCloud: borra el Apple ID y la contraseña de app guardados.
export const DELETE = guard(async (request, user) => {
  await deleteConnection(user.id, 'icloud');
  return json({ ok: true });
});
