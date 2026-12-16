// Genera y guarda el resumen del día de un usuario. Lo usan la tarea programada y el botón "Actualizar".
import { collectDigest, prevWeekStatsFrom } from './digest.js';
import { loadAccounts } from './accounts.js';
import { NEWS_FETCHERS } from './news.js';
import { listRules, saveDigest, deleteOldData, getLastDigestBetween } from './db.js';
import { addDays, localDate, mondayOf } from './time.js';

// Días de resúmenes que se guardan (la semana pasada se usa para comparar)
export const KEEP_DAYS = 14;

/** Borra los resúmenes y estados de mails más viejos que KEEP_DAYS (para todos los usuarios). */
export const cleanupOldData = (day) => deleteOldData(addDays(day, -KEEP_DAYS)).catch((err) => console.error(err));

/**
 * newsFetchers: el cron pasa fuentes compartidas (fetchOnce) para descargarlas una sola vez.
 * cleanup: el cron lo apaga y limpia una sola vez al final.
 */
export async function refreshDigest(userId, now = new Date(), { newsFetchers = NEWS_FETCHERS, cleanup = true } = {}) {
  const monday = mondayOf(localDate(now));
  const [{ accounts, emails }, rules, lastWeek] = await Promise.all([
    loadAccounts(userId),
    listRules(userId),
    // Los totales de la semana pasada salen del último resumen guardado de esa semana (si falla, se piden a Google)
    getLastDigestBetween(userId, addDays(monday, -7), monday).catch(() => null),
  ]);

  const digest = await collectDigest({ accounts, newsFetchers, rules, now, prevWeekStats: prevWeekStatsFrom(lastWeek, monday) });
  digest.account = emails.google[0] || null;
  digest.accounts = emails;
  await saveDigest(userId, digest.day, digest);
  if (cleanup) await cleanupOldData(digest.day);
  return digest;
}
