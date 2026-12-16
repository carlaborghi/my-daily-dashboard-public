import { getSetting, setSetting, listAccounts, setAccountLabel, getLatestDigest, listMailState } from '../lib/db.js';
import { applyState, hiddenMailIds, newsPrefs, parseNewsPrefs, parseLabel, defaultLabel, NEWS_DAYS, LABEL_COLORS } from '../lib/view.js';
import { guard, json, body, targetUserId } from '../lib/http.js';
import { localDate } from '../lib/time.js';
import { refreshDigest } from '../lib/refresh.js';
import { INCLUDE, DEFAULT_CONFIG, parseConfig, publicConfig, sendTelegram, formatMorningMessage, formatWeeklyMessage, prepareMorning, newLinkCode, getBotUsername, findLinkedChat, canEditTelegram } from '../lib/telegram.js';

// Estado de las fuentes y preferencias de novedades de Anthropic del usuario (o de ?user=<id> si es admin).
export const GET = guard(async (request, me) => {
  const uid = await targetUserId(request, me);
  if (uid instanceof Response) return uid;
  const [accounts, news, latest] = await Promise.all([listAccounts(uid), getSetting(uid, 'news'), getLatestDigest(uid)]);
  const [telegram, mailState] = await Promise.all([getTelegram(uid), listMailState(uid)]);
  // Vista previa del mensaje de Telegram con el último resumen y lo que tiene elegido
  const view = latest ? applyState(latest.data, { mailState, news, accounts, today: latest.data.day }) : null;
  const preview = view ? morningText(view, telegram, telegram.include, mailState) : null;
  const weeklyPreview = view ? formatWeeklyMessage(view) : null;
  return json({
    accounts,
    labelColors: LABEL_COLORS,
    sources: latest?.data?.sources || {},
    generatedAt: latest?.data?.generatedAt || null,
    news: newsPrefs(news),
    newsDays: NEWS_DAYS,
    telegram: { ...publicConfig(telegram), preview, weeklyPreview },
  });
});

export const POST = guard(async (request, me) => {
  const uid = await targetUserId(request, me);
  if (uid instanceof Response) return uid;
  const data = await body(request);
  if (data.telegramAction || data.telegram) {
    if (!canEditTelegram(me.role, data.telegramAction)) return json({ error: 'Eso lo configura un admin. Vos podés vincular o desvincular tu Telegram.' }, 403);
    return saveTelegram(uid, data);
  }
  if (data.account) return saveLabel(uid, data.account);
  const { prefs, error } = parseNewsPrefs(data.news);
  if (error) return json({ error }, 400);
  await setSetting(uid, 'news', prefs);
  return json({ ok: true, news: prefs });
});

// Etiqueta de una cuenta conectada. Sin nombre, vuelve a la de por defecto («Gmail 2», «iCloud»…)
async function saveLabel(uid, input) {
  const { account, error } = parseLabel(input);
  if (error) return json({ error }, 400);
  if (!account.label) {
    const all = await listAccounts(uid);
    const current = all.find((a) => a.provider === account.provider && a.email === account.email);
    const others = all.filter((a) => a !== current).map((a) => a.label);
    account.label = defaultLabel(account.provider, others);
    account.color = account.color || current?.color || 'gray';
  }
  const found = await setAccountLabel(uid, account.provider, account.email, account);
  if (!found) return json({ error: 'No encontré esa cuenta. Actualizá la página.' }, 404);
  return json({ ok: true, account });
}

const getTelegram = async (uid) => ({ ...DEFAULT_CONFIG, ...(await getSetting(uid, 'telegram', {})) });

// Resumen de hoy (y el de la semana) como mensajes de Telegram. Si el último resumen guardado no es de hoy, lo arma de nuevo.
async function todayMessages(uid, telegram, include) {
  const today = localDate();
  const latest = await getLatestDigest(uid);
  const digest = latest?.data?.day === today ? latest.data : await refreshDigest(uid);
  const [mailState, news, accounts] = await Promise.all([listMailState(uid), getSetting(uid, 'news'), listAccounts(uid)]);
  const view = applyState(digest, { mailState, news, accounts, today: digest.day });
  return { daily: morningText(view, telegram, include, mailState), weekly: formatWeeklyMessage(view) };
}

// Igual que el mensaje de la mañana (solo lo nuevo y los vencimientos pendientes), sin guardar nada.
function morningText(view, telegram, include, mailState) {
  const today = localDate();
  return formatMorningMessage(prepareMorning(view, telegram, { today, hidden: hiddenMailIds(mailState, today) }).view, { include });
}

// Acciones de Telegram: vincular (link), confirmar el vínculo (check), desvincular (unlink), prueba (test) o guardar preferencias.
async function saveTelegram(uid, data) {
  const current = await getTelegram(uid);
  try {
    switch (data.telegramAction) {
      case 'link': {
        const code = newLinkCode();
        const bot = await getBotUsername();
        await setSetting(uid, 'telegram', { ...current, ...code });
        return json({ ok: true, url: `https://t.me/${bot}?start=${code.linkCode}`, expires: code.linkExpires });
      }
      case 'check': {
        if (!current.linkCode || new Date(current.linkExpires) < new Date()) return json({ error: 'El link venció. Tocá «Abrir Telegram» de nuevo.' }, 400);
        const chat = await findLinkedChat(current.linkCode);
        if (!chat) return json({ error: 'Todavía no le llegó el /start al bot. Mandalo desde Telegram y probá de nuevo.' }, 404);
        const config = { ...current, ...chat, enabled: true, linkCode: null, linkExpires: null };
        await setSetting(uid, 'telegram', config);
        await sendTelegram(config, '✅ Listo: <b>My Daily Dashboard</b> te va a mandar por acá el resumen de la mañana.');
        return json({ ok: true, telegram: publicConfig(config) });
      }
      case 'unlink': {
        const config = { ...current, enabled: false, chatId: null, chatName: '', linkCode: null, linkExpires: null };
        await setSetting(uid, 'telegram', config);
        return json({ ok: true, telegram: publicConfig(config) });
      }
      case 'test': {
        if (!current.chatId) return json({ error: 'Primero vinculá Telegram.' }, 400);
        // La prueba manda el resumen de hoy con lo que está tildado en el formulario (aunque no esté guardado);
        // si está tildado el semanal, lo manda antes, como los lunes
        const include = Array.isArray(data.include) && data.include.every((k) => INCLUDE.includes(k)) ? data.include : current.include;
        const weekly = typeof data.weekly === 'boolean' ? data.weekly : current.weekly !== false;
        const msgs = await todayMessages(uid, current, include);
        if (weekly) await sendTelegram(current, `🧪 <i>Prueba del semanal</i>\n\n${msgs.weekly}`);
        await sendTelegram(current, `🧪 <i>Prueba</i>\n\n${msgs.daily}`);
        return json({ ok: true });
      }
      case undefined:
        break;
      default:
        return json({ error: 'Acción inválida.' }, 400);
    }
  } catch (err) {
    console.error(err);
    return json({ error: `No se pudo hablar con Telegram. ${err.message}` }, 502);
  }
  const { config, error } = parseConfig(data.telegram, current);
  if (error) return json({ error }, 400);
  await setSetting(uid, 'telegram', config);
  return json({ ok: true, telegram: publicConfig(config) });
}
