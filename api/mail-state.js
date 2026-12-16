import { setMailState, clearMailState } from '../lib/db.js';
import { guard, json, body, tomorrow } from '../lib/http.js';

// Marcar un mail como hecho, posponerlo a mañana o deshacer.
export const POST = guard(async (request, user) => {
  const { id, action } = await body(request);
  if (typeof id !== 'string' || !id || id.length > 100) return json({ error: 'Falta el mail.' }, 400);
  if (action === 'done') await setMailState(user.id, id, 'done');
  else if (action === 'snooze') await setMailState(user.id, id, 'snoozed', tomorrow());
  else if (action === 'undo') await clearMailState(user.id, id);
  else return json({ error: 'Acción desconocida.' }, 400);
  return json({ ok: true });
});
