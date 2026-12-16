import { refreshDigest, cleanupOldData } from '../../lib/refresh.js';
import { mapLimit } from '../../lib/async.js';
import { NEWS_FETCHERS, fetchOnce, trackSourceHealth } from '../../lib/news.js';
import { listActiveUserIds, listActiveAdminIds, getSetting, setSetting, listMailState, listAccounts } from '../../lib/db.js';
import { applyState, hiddenMailIds } from '../../lib/view.js';
import { formatMorningMessage, formatWeeklyMessage, formatCronAlert, formatSourceAlert, sendTelegram, shouldSendOn, prepareMorning, wantsWeekly, isMonday } from '../../lib/telegram.js';
import { json, safeEqual } from '../../lib/auth.js';
import { localDate } from '../../lib/time.js';

// Tarea programada de Vercel (ver vercel.json). Vercel manda "Authorization: Bearer <CRON_SECRET>".
// Arma el resumen de cada usuario activo; si falla uno, sigue con los demás.
const CONCURRENCY = 3;

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get('authorization') || '', `Bearer ${secret}`)) return json({ error: 'No autorizado.' }, 401);
  try {
    // Las novedades son iguales para todos: se descargan una sola vez por corrida
    const newsFetchers = fetchOnce(NEWS_FETCHERS);
    const now = new Date();
    // De a varios usuarios a la vez, para que la tarea entre en el tiempo de la función
    const results = await mapLimit(await listActiveUserIds(), CONCURRENCY, async (id) => {
      try {
        const digest = await refreshDigest(id, now, { newsFetchers, cleanup: false });
        return { user: id, ok: true, day: digest.day, telegram: await sendMorningTelegram(id, digest) };
      } catch (err) {
        console.error(`Resumen del usuario ${id}:`, err);
        return { user: id, ok: false, error: String(err.message || err).slice(0, 200) };
      }
    });
    await cleanupOldData(localDate(now));
    await alertAdmins(results);
    if (results.length) await checkNewsSources(newsFetchers, now);
    const failed = results.filter((r) => !r.ok).length;
    return json({ ok: failed === 0, users: results.length, failed }, failed && failed === results.length ? 500 : 200);
  } catch (err) {
    console.error(err);
    return json({ error: 'No se pudo generar el resumen.' }, 500);
  }
}

// Manda el resumen por Telegram si el usuario lo activó y guarda cómo salió (se ve en Notificaciones).
// Si falla, lo anota y sigue: no rompe el resumen.
async function sendMorningTelegram(id, digest) {
  let config;
  try {
    config = await getSetting(id, 'telegram');
    if (!config?.enabled || !config.chatId || !shouldSendOn(digest.day, config.days)) return 'skip';
    const [mailState, news, accounts] = await Promise.all([listMailState(id), getSetting(id, 'news'), listAccounts(id)]);
    const view = applyState(digest, { mailState, news, accounts, today: digest.day });
    // Solo lo nuevo (mails y novedades de ayer u hoy que no se mandaron) y los vencimientos pendientes
    const morning = prepareMorning(view, config, { today: digest.day, hidden: hiddenMailIds(mailState, digest.day) });
    // Los lunes primero va el resumen de la semana; si falla, igual se manda el del día
    let weeklyError = null;
    if (isMonday(digest.day) && wantsWeekly(config)) {
      try {
        await sendTelegram(config, formatWeeklyMessage(morning.view));
      } catch (err) {
        console.error(`Resumen semanal del usuario ${id}:`, err);
        weeklyError = `Semanal: ${String(err.message || err)}`.slice(0, 200);
      }
    }
    await sendTelegram(config, formatMorningMessage(morning.view, { include: config.include }));
    await saveLastSend(id, { ...config, ...morning.memory }, weeklyError ? { ok: false, error: weeklyError } : { ok: true });
    return weeklyError ? 'partial' : 'sent';
  } catch (err) {
    console.error(`Telegram del usuario ${id}:`, err);
    if (config) await saveLastSend(id, config, { ok: false, error: String(err.message || err).slice(0, 200) });
    return 'failed';
  }
}

// Si falló algún usuario, avisa por Telegram a los admins que lo tengan vinculado (los logs duran 1 hora).
// Si el aviso falla, solo queda en el log: no rompe la tarea.
async function alertAdmins(results) {
  const text = formatCronAlert(results, localDate());
  if (!text) return;
  try {
    for (const id of await listActiveAdminIds()) {
      const config = await getSetting(id, 'telegram');
      if (config?.chatId) await sendTelegram(config, text).catch((err) => console.error(`Aviso al admin ${id}:`, err));
    }
  } catch (err) {
    console.error('No se pudo avisar a los admins:', err);
  }
}

// Si una fuente de novedades falla 2 días seguidos (o vuelve a andar), avisa a los admins.
// El estado se guarda en el ajuste 'news_health' de cada admin. Usa lo ya descargado: no vuelve a pedir nada.
async function checkNewsSources(newsFetchers, now) {
  try {
    const entries = await Promise.all(Object.entries(newsFetchers).map(([key, fn]) => fn(now).then(
      () => [key, { ok: true }],
      (err) => [key, { ok: false, error: String(err.message || err) }],
    )));
    const statuses = Object.fromEntries(entries);
    const day = localDate(now);
    for (const id of await listActiveAdminIds()) {
      const { health, ...changes } = trackSourceHealth(await getSetting(id, 'news_health', {}), statuses, day);
      const text = formatSourceAlert(changes);
      const config = text ? await getSetting(id, 'telegram') : null;
      if (config?.chatId) await sendTelegram(config, text).catch((err) => console.error(`Aviso de fuentes al admin ${id}:`, err));
      await setSetting(id, 'news_health', health);
    }
  } catch (err) {
    console.error('No se pudo revisar las fuentes de novedades:', err);
  }
}

async function saveLastSend(id, config, result) {
  try {
    await setSetting(id, 'telegram', { ...config, lastSend: { at: new Date().toISOString(), ...result } });
  } catch (err) {
    console.error(`No se pudo guardar el último envío del usuario ${id}:`, err);
  }
}
