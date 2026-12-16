import { refreshDigest } from '../lib/refresh.js';
import { guard, json } from '../lib/http.js';

// Botón "Actualizar": vuelve a leer las fuentes ahora.
export const POST = guard(async (request, user) => {
  const digest = await refreshDigest(user.id);
  return json({ ok: true, generatedAt: digest.generatedAt });
});
