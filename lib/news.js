// Novedades: blog de Anthropic, release notes de la API de Claude y changelog de Claude Code.
// Todo público y sin IA: fecha, título, resumen y categoría. Cada fuente se trae por separado,
// así si una falla las otras se siguen mostrando.
import { parse } from 'node-html-parser';

export const RELEASE_NOTES_URL = 'https://platform.claude.com/docs/en/release-notes/overview';
export const BLOG_URL = 'https://www.anthropic.com/news';
export const CHANGELOG_URL = 'https://code.claude.com/docs/en/changelog';
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; MyDailyDashboard/1.0)' };

// Fuente de cada novedad: clave del estado en el resumen y nombre que se muestra.
export const SOURCES = {
  anthropic_news: 'Anthropic',
  claude_api: 'API de Claude',
  claude_code: 'Claude Code',
};
// Máximo de días que se pueden elegir: no hace falta guardar más que eso.
export const MAX_DAYS = 10;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// La primera regla que coincide define la categoría.
const CATEGORIES = [
  ['Modelos', /\b(claude (opus|sonnet|haiku)|new model|models api|deprecat|retire)/i],
  ['Agentes', /\b(managed agents|agent sdk|agent skills|skills)\b/i],
  ['SDK', /\b(sdks?|cli|terraform)\b/i],
  ['Administración', /\b(admin api|compliance|enterprise|console|workspace|organization|billing)\b/i],
];

/** "December 10, 2026" → "2026-12-10" */
export function parseDate(text) {
  const m = text.trim().match(/^([A-Za-z]+) (\d{1,2}), (\d{4})$/);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0;
  if (!month) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

// Saca el formato markdown: [texto](url) → texto, `código` → código, **negrita** → negrita.
const plain = (md) => md.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').replace(/\s+/g, ' ').trim();

const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : text);

/** Separa la primera oración del resto. */
function splitSentence(text) {
  const m = text.match(/^(.+?[.!?])\s+(.*)$/);
  return m ? [m[1], m[2]] : [text, ''];
}

export function categorize(text) {
  return CATEGORIES.find(([, re]) => re.test(text))?.[0] || 'API';
}

/** Lee el markdown de las release notes: una novedad por cada punto de cada fecha. */
export function parseReleaseNotes(md) {
  const items = [];
  let date = null;
  let anchor = '';
  for (const line of md.split('\n')) {
    const heading = line.match(/^###\s+(.+?)\s*$/);
    if (heading) {
      date = parseDate(heading[1]);
      anchor = heading[1].toLowerCase().replace(/,/g, '').replace(/\s+/g, '-');
      continue;
    }
    const bullet = line.match(/^\*\s+(.+)$/);
    if (!date || !bullet) continue;
    const raw = bullet[1];
    const [title, rest] = splitSentence(plain(raw));
    if (!title) continue;
    // El link del «See [...]» suele ser el principal; si no hay, el primero de la plataforma.
    const docs = /\]\((https:\/\/platform\.claude\.com\/[^)\s]+)\)/;
    const link = raw.match(new RegExp(`See \\[[^\\]]*${docs.source}`))?.[1] || raw.match(docs)?.[1];
    items.push({
      title: cut(title, 160),
      summary: cut(rest, 220),
      category: categorize(title),
      source: 'claude_api',
      date,
      url: link || `${RELEASE_NOTES_URL}#${anchor}`,
    });
  }
  return items.sort((a, b) => b.date.localeCompare(a.date));
}

/* ---------- Blog de Anthropic (anthropic.com/news) ---------- */

const BLOG_CATEGORIES = {
  announcements: 'Anuncios',
  product: 'Producto',
  policy: 'Políticas',
  research: 'Investigación',
  societal_impacts: 'Impacto social',
  'societal-impacts': 'Impacto social',
  safety: 'Seguridad',
  security: 'Seguridad',
  interpretability: 'Investigación',
  alignment: 'Investigación',
  features: 'Producto',
};

/** "Dec 5, 2026" o "December 5, 2026" → "2026-12-05" */
function parseShortDate(text) {
  const m = text.trim().match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/);
  const month = m ? MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase())) + 1 : 0;
  if (!month) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** Extrae las notas del HTML de anthropic.com/news. Tolera los dos formatos de tarjeta que usa el sitio. */
export function parseBlog(html) {
  const root = parse(html);
  const byUrl = new Map();
  for (const h3 of root.querySelectorAll('h3')) {
    const link = h3.closest('a');
    const href = link?.getAttribute('href');
    if (!href || !href.startsWith('/')) continue;
    const title = clean(h3.text);
    if (!title) continue;

    // Subir hasta encontrar el bloque que tiene la fecha
    let block = link.parentNode;
    let time = null;
    for (let i = 0; i < 6 && block && !time; i++) {
      time = block.querySelector('time');
      if (!time) block = block.parentNode;
    }
    const date = time ? parseShortDate(time.text) : null;
    if (!date) continue;

    const summaryEl = link.querySelector('p') || block.querySelector('[class*="description"] p') || block.querySelector('p:not(:has(a))');
    const catLink = block.querySelectorAll('a').find((a) => {
      const h = a.getAttribute('href') || '';
      return a !== link && /^\/(news|research)\/[a-z_-]+$/.test(h) && !a.querySelector('h3') && clean(a.text).length < 30;
    });
    const catText = catLink ? clean(catLink.text) : '';
    const category = BLOG_CATEGORIES[catText.toLowerCase()] || (href.startsWith('/research/') ? 'Investigación' : 'Anuncios');

    const url = new URL(href, BLOG_URL).toString();
    if (!byUrl.has(url)) byUrl.set(url, { title: cut(title, 160), summary: cut(summaryEl ? clean(summaryEl.text) : '', 220), category, source: 'anthropic_news', date, url });
  }
  return [...byUrl.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/* ---------- Changelog de Claude Code ---------- */

/** Lee el changelog en markdown: una novedad por versión, con el primer cambio como título. */
export function parseChangelog(md) {
  const items = [];
  let current = null;
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const version = lines[i].match(/^\*\*(\d+\.\d+\.\d+)\*\*\s*$/);
    if (version) {
      // La fecha va en la primera línea no vacía después de la versión
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const date = parseDate(lines[j] || '');
      current = date ? { version: version[1], date, changes: [] } : null;
      if (current) items.push(current);
      continue;
    }
    const bullet = lines[i].match(/^\*\s+(.+)$/);
    if (current && bullet) current.changes.push(plain(bullet[1].replace(/\\([[\]])/g, '$1')));
  }
  return items
    .filter((v) => v.changes.length)
    .map((v) => ({
      title: cut(`Claude Code ${v.version}: ${v.changes[0]}`, 160),
      summary: v.changes.length > 1 ? `Y ${v.changes.length - 1} ${v.changes.length === 2 ? 'cambio más' : 'cambios más'}.` : '',
      category: `v${v.version}`,
      source: 'claude_code',
      date: v.date,
      url: CHANGELOG_URL,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/* ---------- Traer ---------- */

/** Fecha AAAA-MM-DD de hace `days` días. */
export function daysAgo(day, days) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

async function fetchText(url, name) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${name} respondió ${res.status}`);
  return res.text();
}

// Solo los últimos MAX_DAYS días (el filtro por usuario se hace al mostrarlas) y con tope por fuente.
const recent = (items, now, limit) => items.filter((n) => n.date >= daysAgo(now.toISOString().slice(0, 10), MAX_DAYS)).slice(0, limit);

/** Cómo se trae cada fuente: clave del estado en el resumen → función. */
export const NEWS_FETCHERS = {
  anthropic_news: async (now = new Date()) => recent(parseBlog(await fetchText(BLOG_URL, 'anthropic.com')), now, 15),
  claude_api: async (now = new Date()) => recent(parseReleaseNotes(await fetchText(`${RELEASE_NOTES_URL}.md`, 'Las release notes')), now, 30),
  claude_code: async (now = new Date()) => recent(parseChangelog(await fetchText(`${CHANGELOG_URL}.md`, 'El changelog de Claude Code')), now, 15),
};

/** Las mismas fuentes, pero cada una se descarga una sola vez y el resultado (o el error) se reusa. */
export function fetchOnce(fetchers) {
  const cache = new Map();
  return Object.fromEntries(Object.entries(fetchers).map(([key, fn]) => [key, (now) => {
    if (!cache.has(key)) cache.set(key, Promise.resolve().then(() => fn(now)));
    return cache.get(key);
  }]));
}

/** Junta las novedades de todas las fuentes, de la más nueva a la más vieja. */
export const mergeNews = (lists) => lists.flat().sort((a, b) => b.date.localeCompare(a.date));

/**
 * Lleva la cuenta de qué fuentes de novedades fallan y decide cuándo avisar. Función pura.
 * prev: { [fuente]: { failingSince, alerted } } guardado de la corrida anterior.
 * statuses: { [fuente]: { ok, error? } } de hoy. day: "aaaa-mm-dd".
 * Avisa una vez cuando una fuente falla 2 días seguidos, y otra cuando vuelve a andar.
 */
export function trackSourceHealth(prev = {}, statuses, day) {
  const health = {};
  const failing = [];
  const recovered = [];
  for (const [key, status] of Object.entries(statuses)) {
    const before = prev[key] || { failingSince: null, alerted: false };
    if (status.ok) {
      if (before.alerted) recovered.push({ key });
      health[key] = { failingSince: null, alerted: false };
      continue;
    }
    const failingSince = before.failingSince || day;
    const alert = !before.alerted && failingSince < day;
    if (alert) failing.push({ key, since: failingSince, error: status.error || '' });
    health[key] = { failingSince, alerted: before.alerted || alert };
  }
  return { health, failing, recovered };
}

