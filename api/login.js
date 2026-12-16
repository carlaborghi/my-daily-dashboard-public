import { createSession, sessionCookie, clearCookie, checkPassword, json, ipKey, clientIp, isDemo } from '../lib/auth.js';
import { body, sameOrigin, isLocal, currentUser } from '../lib/http.js';
import { login, publicUser } from '../lib/users.js';
import { hashPassword, verifyPassword, MIN_LENGTH, MAX_LENGTH } from '../lib/password.js';

// Quién está conectado (nombre, mail y rol para el menú de perfil).
export async function GET(request) {
  try {
    const user = await currentUser(request);
    return user ? json({ user: publicUser(user) }) : json({ error: 'Tenés que iniciar sesión.' }, 401);
  } catch (err) {
    console.error(err);
    return json({ error: 'Algo salió mal. Probá de nuevo en un rato.' }, 500);
  }
}

// Cambiar la propia contraseña (obligatorio después de una contraseña temporal).
export async function PATCH(request) {
  if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Tenés que iniciar sesión.' }, 401);
    const { current, password } = await body(request);
    if (typeof password !== 'string' || password.length < MIN_LENGTH || password.length > MAX_LENGTH) return json({ error: `La contraseña nueva tiene que tener entre ${MIN_LENGTH} y ${MAX_LENGTH} caracteres.` }, 400);
    if (password === current) return json({ error: 'La contraseña nueva tiene que ser distinta de la actual.' }, 400);
    const { getUserForLogin, updateUser } = await import('../lib/db.js');
    const full = await getUserForLogin(user.email);
    if (!(await verifyPassword(current, full?.password_hash))) return json({ error: 'La contraseña actual no es correcta.' }, 400);
    // Sube la versión de sesión: se cierran las demás sesiones abiertas y esta recibe una cookie nueva
    const version = (user.session_version ?? 0) + 1;
    await updateUser(user.id, { password_hash: await hashPassword(password), must_change_password: false, session_version: version });
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(await createSession(user.id, version), { secure: !isLocal() }) });
  } catch (err) {
    console.error(err);
    return json({ error: 'No se pudo cambiar la contraseña. Probá de nuevo en un rato.' }, 500);
  }
}

// Ingresar con mail y contraseña.
export async function POST(request) {
  if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
  try {
    const data = await body(request);
    let result;
    if (isDemo()) {
      // Modo demo: sin base; entra cualquier mail con APP_PASSWORD, como admin
      result = (await checkPassword(data.password)) ? { user: { id: 1 } } : { status: 401, error: 'El mail o la contraseña no son correctos.' };
    } else {
      result = await login(data, await import('../lib/db.js'), Date.now(), { ip: await ipKey(clientIp(request)) });
    }
    if (!result.user) {
      if (result.status === 401) await new Promise((r) => setTimeout(r, 800)); // frena intentos repetidos
      const headers = result.minutes ? { 'retry-after': String(result.minutes * 60) } : {};
      return json({ error: result.error }, result.status, headers);
    }
    return json({ ok: true, mustChangePassword: Boolean(result.user.must_change_password) }, 200, { 'set-cookie': sessionCookie(await createSession(result.user.id, result.user.session_version ?? 0), { secure: !isLocal() }) });
  } catch (err) {
    // Si no se puede consultar la base, no se deja entrar (falla cerrado)
    console.error(err);
    return json({ error: 'No se pudo iniciar sesión. Probá de nuevo en un rato.' }, 503);
  }
}

// Cerrar sesión (DELETE en el mismo archivo: el plan Hobby de Vercel permite hasta 12 funciones).
// Con ?todas=1 cierra la sesión en todos los dispositivos: sube la versión y ninguna cookie anterior vale más.
export async function DELETE(request) {
  if (new URL(request.url).searchParams.get('todas') === '1') {
    if (!sameOrigin(request)) return json({ error: 'Origen no permitido.' }, 403);
    try {
      const user = await currentUser(request);
      if (user && !isDemo()) {
        const { updateUser } = await import('../lib/db.js');
        await updateUser(user.id, { session_version: (user.session_version ?? 0) + 1 });
      }
    } catch (err) {
      console.error(err);
      return json({ error: 'No se pudieron cerrar las sesiones. Probá de nuevo en un rato.' }, 500);
    }
  }
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}
