// Priorización de mails sin IA: reglas propias + señales simples. Cada mail dice por qué quedó donde quedó.
export const GROUPS = ['urgent', 'important', 'later'];
export const RULE_KINDS = ['vip', 'later', 'not_urgent'];

// Señales que suman (o restan) puntos para que un mail sea urgente. Urgente con URGENT_SCORE o más.
export const URGENT_SCORE = 3;
const STRONG_WORDS = ['urgente', 'vence', 'vencimiento', 'último aviso', 'ultimo aviso', 'asap', 'inmediato', 'deadline'];
const WEAK_WORDS = ['hoy'];
export const POINTS = { strongWord: 3, weakWord: 1, due: 2, important: 1, person: 1, automated: -2 };
const AUTOMATED = /(no-?reply|notifications?|notificaciones|avisos?@|alertas?@|mailer|newsletter|news@|info@|hello@|marketing)/i;

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** ¿El remitente coincide con la regla? Coincide por nombre, mail o dominio. */
export function matchesRule(mail, value) {
  const v = norm(value).trim();
  if (!v) return false;
  return norm(mail.fromName).includes(v) || norm(mail.fromEmail).includes(v);
}

const findWord = (text, words) => words.find((w) => new RegExp(`(^|[^a-z])${norm(w)}([^a-z]|$)`).test(text));
const signed = (n) => (n > 0 ? `+${n}` : String(n));

/**
 * Puntos de urgencia de un mail y por qué. Función pura.
 * @returns { score, reasons: ['menciona «urgente» (+3)', ...] }
 */
export function urgencyScore(mail) {
  const text = norm(`${mail.subject} ${mail.snippet}`);
  const labels = mail.labels || [];
  const automated = AUTOMATED.test(mail.fromEmail || '');
  const strong = findWord(text, STRONG_WORDS);
  const weak = findWord(text, WEAK_WORDS);
  const signals = [
    [strong, POINTS.strongWord, `menciona «${strong}»`],
    [weak, POINTS.weakWord, `menciona «${weak}»`],
    [findDue(mail), POINTS.due, 'tiene un vencimiento con monto'],
    [labels.includes('IMPORTANT'), POINTS.important, 'Gmail lo marcó como importante'],
    [!automated, POINTS.person, 'te escribió una persona'],
    [automated, POINTS.automated, 'es un mail automático'],
  ].filter(([on]) => on);
  return {
    score: signals.reduce((t, [, n]) => t + n, 0),
    reasons: signals.map(([, n, why]) => `${why} (${signed(n)})`),
  };
}

/** Grupo de un mail que no es urgente (sin mirar las reglas del usuario). */
function notUrgentGroup(mail) {
  if (mail.newsletter) return { group: 'later', why: 'Es un newsletter.' };
  if ((mail.labels || []).includes('IMPORTANT')) return { group: 'important', why: 'Gmail lo marcó como importante.' };
  if (AUTOMATED.test(mail.fromEmail || '')) return { group: 'later', why: 'Es un mail automático.' };
  return { group: 'important', why: 'Te escribió una persona.' };
}

/**
 * @param mail { fromName, fromEmail, subject, snippet, labels, newsletter }
 * @param rules [{ kind: 'vip' | 'later' | 'not_urgent', value }]
 * @returns { group, why }
 */
export function classify(mail, rules = []) {
  const vip = rules.find((r) => r.kind === 'vip' && matchesRule(mail, r.value));
  if (vip) return { group: 'urgent', why: `Está en tu lista «Siempre urgente» (${vip.value}).`, rule: 'vip' };

  const later = rules.find((r) => r.kind === 'later' && matchesRule(mail, r.value));
  if (later) return { group: 'later', why: `Está en tu lista «Siempre para leer después» (${later.value}).` };

  const labels = mail.labels || [];
  if (labels.includes('CATEGORY_PROMOTIONS')) return { group: 'later', why: 'Gmail lo marcó como promoción.' };
  if (labels.includes('CATEGORY_SOCIAL')) return { group: 'later', why: 'Es una notificación de redes sociales.' };

  const notUrgent = rules.find((r) => r.kind === 'not_urgent' && matchesRule(mail, r.value));
  if (notUrgent) return { group: notUrgentGroup(mail).group, why: `Está en tu lista «Nunca urgente» (${notUrgent.value}).` };

  if (!mail.newsletter) {
    const { score, reasons } = urgencyScore(mail);
    if (score >= URGENT_SCORE) return { group: 'urgent', why: `Suma ${score} puntos: ${reasons.join(', ')}.` };
  }
  return notUrgentGroup(mail);
}

const AMOUNT = /(?:\$|ars|u\$s|usd)\s?\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?/i;
const DUE_DATE = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;

/** Busca vencimientos en un mail: menciona "vence/vencimiento" y tiene un monto. */
export function findDue(mail) {
  const text = `${mail.subject} ${mail.snippet}`;
  if (!/venc/i.test(text)) return null;
  const amount = text.match(AMOUNT);
  if (!amount) return null;
  const d = text.match(DUE_DATE);
  return {
    concept: mail.subject,
    from: mail.fromName,
    amount: amount[0].replace(/^(\$|ars|u\$s|usd)\s?/i, (m) => (m.trim() === '$' ? '$ ' : `${m.trim().toUpperCase()} `)),
    due: d ? `${d[1].padStart(2, '0')}/${d[2].padStart(2, '0')}` : null,
    mailId: mail.id,
    link: mail.link,
    account: mail.account,
    accountEmail: mail.accountEmail || null,
  };
}
