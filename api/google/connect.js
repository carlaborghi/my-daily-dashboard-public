import { authUrl } from '../../lib/google.js';
import { deleteConnection } from '../../lib/db.js';
import { guard, json, isLocal } from '../../lib/http.js';

// Redirige a Google para autorizar Calendar y Gmail (solo lectura).
export const GET = guard(async () => {
  const state = crypto.randomUUID();
  return new Response(null, {
    status: 302,
    headers: {
      location: authUrl(state),
      'set-cookie': `mdd_oauth_state=${state}; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=600${isLocal() ? '' : '; Secure'}`,
    },
  });
});

// Desconecta una cuenta de Google: DELETE ?email=<cuenta> (en el mismo archivo: el plan Hobby de Vercel permite hasta 12 funciones).
export const DELETE = guard(async (request, user) => {
  const email = (new URL(request.url).searchParams.get('email') || '').trim().toLowerCase();
  if (!email) return json({ error: 'Indicá qué cuenta de Google desconectar.' }, 400);
  await deleteConnection(user.id, 'google', email);
  return json({ ok: true });
});
