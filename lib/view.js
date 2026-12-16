import { daysAgo } from './news.js';

// Preferencias de novedades de cada usuario: si las ve y de hasta cuántos días.
export const NEWS_DAYS = [3, 5, 7, 10];
export const NEWS_DEFAULT = { enabled: true, maxDays: 5 };

export function newsPrefs(saved) {
  const prefs = { ...NEWS_DEFAULT, ...(saved || {}) };
  return { enabled: prefs.enabled !== false, maxDays: NEWS_DAYS.includes(prefs.maxDays) ? prefs.maxDays : NEWS_DEFAULT.maxDays };
}

/** Valida lo que manda la pantalla. Devuelve { prefs } o { error }. */
export function parseNewsPrefs(input) {
  if (!input || typeof input.enabled !== 'boolean' || !NEWS_DAYS.includes(input.maxDays)) return { error: 'Elegí si mostrar las novedades y de hasta cuántos días.' };
  return { prefs: { enabled: input.enabled, maxDays: input.maxDays } };
}

// Etiquetas de las cuentas: las elige cada usuario para reconocer de qué cuenta es cada mail.
export const LABEL_COLORS = ['violet', 'blue', 'cyan', 'pink', 'orange', 'gray'];
export const LABEL_MAX = 20;
const PROVIDERS = ['google', 'icloud'];

// Etiqueta por defecto al conectar una cuenta: «Gmail», «Gmail 2»… (el primer nombre libre) o «iCloud»
const DEFAULT_NAMES = { google: 'Gmail', icloud: 'iCloud' };

export function defaultLabel(provider, taken = []) {
  const used = new Set(taken.map((t) => String(t).toLowerCase()));
  const base = DEFAULT_NAMES[provider] || 'Cuenta';
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base} ${i}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** Primer color de la paleta que no usa otra cuenta (si están todos usados, vuelve a empezar). */
export function nextColor(used = []) {
  return LABEL_COLORS.find((c) => !used.includes(c)) || LABEL_COLORS[used.length % LABEL_COLORS.length];
}

/** Completa con la etiqueta por defecto las cuentas que no tienen (las conectadas antes de que existieran). */
export function withDefaultLabels(accounts) {
  const out = accounts.map((a) => ({ ...a }));
  const taken = out.filter((a) => a.label).map((a) => a.label);
  const colors = out.filter((a) => a.color).map((a) => a.color);
  for (const a of out) {
    if (a.label) continue;
    a.label = defaultLabel(a.provider, taken);
    taken.push(a.label);
    if (!a.color) { a.color = nextColor(colors); colors.push(a.color); }
  }
  return out;
}

/** Valida la etiqueta que manda la pantalla. Sin nombre, vuelve a la de por defecto (label null). Devuelve { account } o { error }. */
export function parseLabel(input) {
  const provider = input?.provider;
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!PROVIDERS.includes(provider) || !email) return { error: 'No encontré esa cuenta.' };
  const label = String(input.label ?? '').trim().replace(/\s+/g, ' ');
  if (!label) return { account: { provider, email, label: null, color: LABEL_COLORS.includes(input.color) ? input.color : null } };
  if (label.length > LABEL_MAX) return { error: `La etiqueta puede tener hasta ${LABEL_MAX} caracteres.` };
  if (!LABEL_COLORS.includes(input.color)) return { error: 'Elegí un color para la etiqueta.' };
  return { account: { provider, email, label, color: input.color } };
}

/**
 * Pone a cada mail, vencimiento y evento la etiqueta de su cuenta ({ name, color } o null).
 * Se aplica al mostrar, así un cambio de etiqueta se ve enseguida. Los resúmenes viejos no traen la cuenta: se usa la única que había.
 */
export function applyLabels(digest, accounts = []) {
  const labels = new Map(accounts.filter((a) => a.label).map((a) => [`${a.provider}|${a.email}`, { name: a.label, color: a.color }]));
  const legacy = { google: digest.account, icloud: digest.accounts?.icloud };
  // Mails y vencimientos dicen la cuenta en `account` (gmail / icloud); los eventos, en `source` (google / icloud)
  const labelOf = (x) => {
    const provider = x.account === 'icloud' || x.source === 'icloud' ? 'icloud' : 'google';
    const email = String(x.accountEmail || legacy[provider] || '').toLowerCase();
    return labels.get(`${provider}|${email}`) || null;
  };
  const tag = (list) => (list || []).map((x) => ({ ...x, label: labelOf(x) }));
  return {
    ...digest,
    mails: tag(digest.mails),
    dues: tag(digest.dues),
    ...(digest.sent ? { sent: tag(digest.sent), received: tag(digest.received) } : {}), // semanas anteriores
    ...(digest.today ? { today: { ...digest.today, events: tag(digest.today.events) } } : {}),
    ...(digest.week ? { week: { ...digest.week, days: (digest.week.days || []).map((d) => ({ ...d, events: tag(d.events) })) } } : {}),
  };
}

// Prepara el resumen guardado para mostrarlo: saca mails hechos o pospuestos y filtra las novedades.
/** Ids de los mails marcados como hechos o pospuestos hasta después de hoy. */
export const hiddenMailIds = (mailState = [], today) =>
  new Set(mailState.filter((s) => s.state === 'done' || (s.state === 'snoozed' && s.until && s.until > today)).map((s) => s.mail_id));

export function applyState(saved, { mailState = [], news = null, accounts = [], today }) {
  const digest = applyLabels(saved, accounts);
  const hidden = hiddenMailIds(mailState, today);
  const prefs = newsPrefs(news);
  const from = daysAgo(today, prefs.maxDays);
  return {
    ...digest,
    stale: digest.day !== today,
    mails: (digest.mails || []).filter((m) => !hidden.has(m.id)),
    dues: (digest.dues || []).filter((d) => !hidden.has(d.mailId)),
    news: prefs.enabled ? (digest.news || []).filter((n) => n.date && n.date >= from) : [],
    newsPrefs: prefs,
  };
}
