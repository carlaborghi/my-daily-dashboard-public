import { getLatestDigest, listMailState, getSetting, listAccounts } from '../lib/db.js';
import { applyState, applyLabels } from '../lib/view.js';
import { collectWeek, parseWeek } from '../lib/digest.js';
import { loadAccounts } from '../lib/accounts.js';
import { rateLimit } from '../lib/async.js';
import { guard, json, today } from '../lib/http.js';

// Devuelve el último resumen (día y semana) listo para mostrar. Con ?week=<lunes>, una semana anterior o futura.
export const GET = guard(async (request, user) => {
  const week = new URL(request.url).searchParams.get('week');
  if (week !== null) return otherWeek(user, week);
  const row = await getLatestDigest(user.id);
  if (!row) return json({ empty: true });
  const [mailState, news, accounts] = await Promise.all([listMailState(user.id), getSetting(user.id, 'news'), listAccounts(user.id)]);
  return json(applyState(row.data, { mailState, news, accounts, today: today() }));
});

// Cada semana son muchos pedidos a Google e iCloud: alcanza para recorrer las 24 (12 atrás y 12 adelante) y volver a intentar, no para repetir sin parar
const canAsk = rateLimit(30, 5 * 60000);

// Semana anterior o futura: se pide a Google e iCloud en el momento y no se guarda nada
async function otherWeek(user, value) {
  const week = parseWeek(value, today());
  if (!week) return json({ error: 'Esa semana no está disponible.' }, 400);
  if (!canAsk(user.id)) return json({ error: 'Miraste muchas semanas seguidas. Probá de nuevo en unos minutos.' }, 429);
  const [{ accounts, emails }, labeled] = await Promise.all([loadAccounts(user.id), listAccounts(user.id)]);
  const data = await collectWeek({ accounts, ...week });
  // El detalle de un error queda en los logs: a la pantalla solo le hace falta saber qué fuente falló
  for (const [key, s] of Object.entries(data.sources)) {
    if (!s.ok) console.error(`Semana ${week.monday}, usuario ${user.id}, ${key.split(':')[0]}:`, s.error);
    delete s.error;
  }
  // labels: las etiquetas de todas las cuentas, para el filtro (aunque una no tenga nada esa semana)
  return json({ ...applyLabels(data, labeled), accounts: emails, labels: labeled.map((a) => ({ name: a.label, color: a.color })) });
}
