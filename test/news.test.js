import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseReleaseNotes, parseBlog, parseChangelog, mergeNews, parseDate, daysAgo, RELEASE_NOTES_URL } from '../lib/news.js';

const md = readFileSync(new URL('./fixtures/release-notes.md', import.meta.url), 'utf8');

test('lee una novedad por cada punto de las release notes', () => {
  const news = parseReleaseNotes(md);
  assert.equal(news.length, 5);
  assert.deepEqual(news.map((n) => n.date), ['2026-12-09', '2026-12-09', '2026-12-03', '2026-12-03', '2026-11-30']);
  assert.equal(news[0].title, 'We’ve launched async tools on the Messages API.');
  assert.match(news[0].summary, /^Your application can now answer/);
});

test('saca el formato markdown sin romper los nombres con guion bajo', () => {
  const n = parseReleaseNotes(md).find((x) => x.title.startsWith('A Compliance'));
  assert.match(n.title, /read:compliance_org_data/);
  assert.doesNotMatch(n.title, /[`[\]]/);
});

test('usa el link del «See …» o el primero; si no hay, el de la fecha', () => {
  const news = parseReleaseNotes(md);
  assert.equal(news[0].url, 'https://platform.claude.com/docs/en/agents-and-tools/tool-use/async-tools');
  assert.equal(news[1].url, 'https://platform.claude.com/docs/en/managed-agents/permission-policies#custom-tools');
  assert.equal(news[2].url, `${RELEASE_NOTES_URL}#december-3-2026`);
});

test('asigna categoría por palabras clave de la primera oración', () => {
  assert.deepEqual(parseReleaseNotes(md).map((n) => n.category), ['API', 'Agentes', 'SDK', 'Administración', 'Modelos']);
});

test('fechas', () => {
  assert.equal(parseDate('December 9, 2026'), '2026-12-09');
  assert.equal(parseDate('Diciembre 9, 2026'), null);
  assert.equal(daysAgo('2026-12-03', 5), '2026-11-28');
});

test('una página sin fechas devuelve una lista vacía', () => {
  assert.deepEqual(parseReleaseNotes('# Hola\n\n* un punto suelto'), []);
});

test('las release notes quedan marcadas como API de Claude', () => {
  assert.ok(parseReleaseNotes(md).every((n) => n.source === 'claude_api'));
});

test('blog de Anthropic: título, bajada, categoría, fecha, sin repetidos', () => {
  const news = parseBlog(readFileSync(new URL('./fixtures/blog.html', import.meta.url), 'utf8'));
  assert.equal(news.length, 2);
  assert.deepEqual(news[0], {
    title: 'Updating the risk assessments',
    summary: 'We’re publishing two updates.',
    category: 'Anuncios',
    source: 'anthropic_news',
    date: '2026-12-10',
    url: 'https://www.anthropic.com/news/risk-report-updates',
  });
  assert.equal(news[1].category, 'Investigación');
  assert.equal(news[1].summary, 'A new method.');
  assert.equal(news[1].date, '2026-12-04');
});

test('changelog de Claude Code: una novedad por versión con fecha', () => {
  const news = parseChangelog(readFileSync(new URL('./fixtures/changelog.md', import.meta.url), 'utf8'));
  assert.equal(news.length, 2);
  assert.equal(news[0].title, 'Claude Code 2.1.345: Added a way to resume workflows: press p in /workflows');
  assert.equal(news[0].summary, 'Y 2 cambios más.');
  assert.equal(news[0].category, 'v2.1.345');
  assert.equal(news[0].date, '2026-12-10');
  assert.equal(news[0].source, 'claude_code');
  assert.equal(news[1].summary, '');
});

test('junta las fuentes de la más nueva a la más vieja', () => {
  const merged = mergeNews([[{ date: '2026-12-03' }], [], [{ date: '2026-12-10' }, { date: '2026-12-01' }]]);
  assert.deepEqual(merged.map((n) => n.date), ['2026-12-10', '2026-12-03', '2026-12-01']);
});

test('fetchOnce descarga cada fuente una sola vez y reusa el resultado o el error', async () => {
  const { fetchOnce } = await import('../lib/news.js');
  const calls = { a: 0, b: 0 };
  const shared = fetchOnce({
    a: async () => { calls.a++; return [{ title: 'x' }]; },
    b: async () => { calls.b++; throw new Error('caído'); },
  });
  const now = new Date();
  const [a1, a2] = await Promise.all([shared.a(now), shared.a(now)]);
  assert.equal(a1, a2);
  await assert.rejects(shared.b(now), /caído/);
  await assert.rejects(shared.b(now), /caído/);
  assert.deepEqual(calls, { a: 1, b: 1 });
});

test('avisa cuando una fuente de novedades falla 2 días seguidos, una sola vez, y cuando vuelve', async () => {
  const { trackSourceHealth } = await import('../lib/news.js');
  const { formatSourceAlert } = await import('../lib/telegram.js');
  const down = { anthropic_news: { ok: false, error: 'anthropic.com respondió 503' }, claude_code: { ok: true } };

  // Día 1: falla, pero todavía no avisa
  let r = trackSourceHealth({}, down, '2026-12-10');
  assert.deepEqual(r.failing, []);
  assert.equal(formatSourceAlert(r), null);

  // Día 2: sigue fallando → avisa
  r = trackSourceHealth(r.health, down, '2026-12-11');
  assert.equal(r.failing.length, 1);
  assert.match(formatSourceAlert(r), /<b>Anthropic<\/b> falla desde el 2026-12-10: anthropic\.com respondió 503/);

  // Día 3: sigue fallando → no repite el aviso
  r = trackSourceHealth(r.health, down, '2026-12-12');
  assert.equal(formatSourceAlert(r), null);

  // Día 4: vuelve a andar → avisa que se recuperó
  r = trackSourceHealth(r.health, { anthropic_news: { ok: true }, claude_code: { ok: true } }, '2026-12-13');
  assert.match(formatSourceAlert(r), /<b>Anthropic<\/b> volvió a andar/);
  assert.deepEqual(r.health.anthropic_news, { failingSince: null, alerted: false });
});

test('una falla de un solo día que se recupera no genera ningún aviso', async () => {
  const { trackSourceHealth } = await import('../lib/news.js');
  const { formatSourceAlert } = await import('../lib/telegram.js');
  let r = trackSourceHealth({}, { claude_api: { ok: false } }, '2026-12-10');
  r = trackSourceHealth(r.health, { claude_api: { ok: true } }, '2026-12-11');
  assert.equal(formatSourceAlert(r), null);
});
