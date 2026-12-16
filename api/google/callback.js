import { readCookie } from '../../lib/auth.js';
import { exchangeCode } from '../../lib/google.js';
import { saveConnection } from '../../lib/db.js';
import { refreshDigest } from '../../lib/refresh.js';
import { guard, isLocal } from '../../lib/http.js';

// Vuelve a Ajustes. Si la cuenta es nueva, Ajustes abre la ventana para ponerle etiqueta.
// Siempre borra la cookie del state: sirve para un solo intento.
const back = (result, email = null) => {
  const p = new URLSearchParams({ google: result });
  if (email) p.set('nueva', email);
  const clearState = `mdd_oauth_state=; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=0${isLocal() ? '' : '; Secure'}`;
  return new Response(null, { status: 302, headers: { location: `/ajustes.html?${p}`, 'set-cookie': clearState } });
};

export const GET = guard(async (request, user) => {
  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  if (!state || state !== readCookie(request, 'mdd_oauth_state')) return back('error');
  if (url.searchParams.get('error')) return back('cancelado');

  const { refreshToken, email } = await exchangeCode(url.searchParams.get('code'));
  if (!refreshToken || !email) return back('error');
  const isNew = await saveConnection(user.id, 'google', { email, refreshToken });
  await refreshDigest(user.id).catch((err) => console.error(err)); // resumen con la cuenta nueva
  return back('ok', isNew ? email : null);
});
