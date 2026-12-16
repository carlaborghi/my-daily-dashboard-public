import { test } from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../lib/telegram.js');
const { formatMorningMessage, shouldSendOn, parseConfig, publicConfig, sendTelegram, telegramApi, findLinkedChat, newLinkCode, MAX_LENGTH, DEFAULT_CONFIG, canEditTelegram } = await import('../lib/telegram.js');
const { demoDigest } = await import('./fixtures/demo.js');

// fetch falso que responde como la API de Telegram y anota lo que se pidió
function fakeTelegram(result, { ok = true, status = 200, description } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(ok ? { ok, result } : { ok, description }), { status });
  };
  return { calls, opts: { fetchImpl, token: '123:ABC' } };
}

test('arma el mensaje con agenda, superposiciones, cumples, urgentes, vencimientos y novedades', () => {
  const text = formatMorningMessage(demoDigest());
  assert.match(text, /^<b>[A-ZÁÉ]+ \d{1,2} de [A-Z][a-z]+<\/b>\n/);
  assert.match(text, /08:30 Daily del equipo/);
  assert.match(text, /Entrevista: diseñadora UX ⚠️ se superpone/);
  assert.match(text, /<b>Cumpleaños<\/b>\n• Sofía Ruiz \(34\)/);
  assert.doesNotMatch(text, /Agenda<\/b>[^🎂]*Cumple/); // el cumple no se repite en la agenda
  assert.match(text, /Martín Gómez: Necesito tu OK/);
  assert.match(text, /Vencimientos/);
  assert.match(text, /para leer después/);
  assert.match(text, /<b>Novedades<\/b>\n• Claude Code 2\.1\.345/);
  assert.match(text, /• Anthropic: Updating the alignment/);
  assert.match(text, /• API de Claude: We’ve launched async tools on the Messages API/);
});

test('el título es la fecha: día en mayúsculas y mes con mayúscula', () => {
  const { titleDate } = mod;
  assert.equal(titleDate('2026-12-11'), 'VIERNES 11 de Diciembre');
  assert.equal(titleDate('2026-12-16'), 'MIÉRCOLES 16 de Diciembre');
});

test('escapa los textos para el HTML de Telegram', () => {
  const d = demoDigest();
  const events = [{ title: 'Reunión <equipo> & cliente', startTime: '10:00', allDay: false }];
  const text = formatMorningMessage({ ...d, today: { events } }, { include: ['agenda'] });
  assert.match(text, /Reunión &lt;equipo&gt; &amp; cliente/);
  assert.equal(text.replace(/<\/?b>/g, '').includes('<'), false);
});

test('respeta lo que eligió incluir', () => {
  const text = formatMorningMessage(demoDigest(), { include: ['agenda'] });
  assert.match(text, /Agenda/);
  assert.doesNotMatch(text, /Mails urgentes|Cumpleaños|Novedades|leer después/);
});

test('sin eventos lo dice y no pasa del largo máximo', () => {
  const d = demoDigest();
  assert.match(formatMorningMessage({ ...d, today: { events: [] } }, { include: ['agenda'] }), /Sin eventos\./);
  const many = Array.from({ length: 400 }, (_, i) => ({ id: `m${i}`, group: 'urgent', fromName: `Persona ${i}`, subject: 'Un asunto bastante largo para llenar el mensaje' }));
  const text = formatMorningMessage({ ...d, mails: many });
  assert.ok(text.length <= MAX_LENGTH);
});

test('días: todos o lunes a viernes', () => {
  assert.equal(shouldSendOn('2026-12-13', 'all'), true);
  assert.equal(shouldSendOn('2026-12-13', 'weekdays'), false); // domingo
  assert.equal(shouldSendOn('2026-12-14', 'weekdays'), true); // lunes
});

test('valida las preferencias y no deja activar sin vincular', () => {
  const linked = { ...DEFAULT_CONFIG, chatId: '42', chatName: 'Carla' };
  const base = { enabled: true, days: 'weekdays', include: ['agenda'] };
  const { config } = parseConfig(base, linked);
  assert.equal(config.chatId, '42');
  assert.equal(config.days, 'weekdays');
  assert.ok(parseConfig(base, DEFAULT_CONFIG).error);
  assert.ok(parseConfig({ ...base, enabled: false }, DEFAULT_CONFIG).config);
  assert.ok(parseConfig({ ...base, days: 'x' }, linked).error);
  assert.ok(parseConfig({ ...base, include: ['otra'] }, linked).error);
});

test('lo público no muestra el chat ni el código', () => {
  const pub = publicConfig({ ...DEFAULT_CONFIG, chatId: '42', chatName: 'Carla', linkCode: 'abc', lastSend: { ok: true, at: 'x' } });
  assert.deepEqual(pub, { enabled: false, linked: true, chatName: 'Carla', days: 'all', include: DEFAULT_CONFIG.include, weekly: true, lastSend: { ok: true, at: 'x' } });
});

test('el código de vínculo es aleatorio y vence', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const a = newLinkCode(now);
  assert.match(a.linkCode, /^[0-9a-f]{24}$/);
  assert.notEqual(a.linkCode, newLinkCode(now).linkCode);
  assert.equal(a.linkExpires, '2026-12-11T10:15:00.000Z');
});

test('manda al chat vinculado en modo HTML', async () => {
  const { calls, opts } = fakeTelegram({ message_id: 1 });
  await sendTelegram({ chatId: '42' }, 'Hola <b>mundo</b>', opts);
  assert.equal(calls[0].url, 'https://api.telegram.org/bot123:ABC/sendMessage');
  assert.deepEqual(calls[0].body, { chat_id: '42', text: 'Hola <b>mundo</b>', parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
  await assert.rejects(sendTelegram({ chatId: null }, 'x', opts));
});

test('si Telegram responde con error, falla con su motivo y sin el token', async () => {
  const { opts } = fakeTelegram(null, { ok: false, status: 403, description: 'Forbidden: bot was blocked by the user' });
  await assert.rejects(sendTelegram({ chatId: '42' }, 'x', opts), (err) => /blocked/.test(err.message) && !err.message.includes('123:ABC'));
  await assert.rejects(telegramApi('getMe', {}, { token: '' }), /TELEGRAM_BOT_TOKEN/);
});

test('encuentra el chat que mandó /start con el código', async () => {
  const updates = [
    { update_id: 1, message: { text: '/start otro', chat: { id: 7, first_name: 'Otra' } } },
    { update_id: 2, message: { text: '/start abc123', chat: { id: 42, first_name: 'Carla', last_name: 'B', username: 'carla' } } },
    { update_id: 3, message: { text: 'hola', chat: { id: 42 } } },
  ];
  const { opts } = fakeTelegram(updates);
  assert.deepEqual(await findLinkedChat('abc123', opts), { chatId: '42', chatName: 'Carla B (@carla)' });
  assert.equal(await findLinkedChat('nada', opts), null);
});

test('novedades: primero la más nueva de cada fuente', () => {
  const news = [
    { source: 'claude_code', date: '2026-12-10', title: 'a' },
    { source: 'claude_code', date: '2026-12-09', title: 'b' },
    { source: 'claude_code', date: '2026-12-08', title: 'c' },
    { source: 'anthropic_news', date: '2026-12-01', title: 'd' },
  ];
  assert.deepEqual(mod.pickNews(news, 3).map((n) => n.title), ['a', 'b', 'd']);
});

test('mensaje de la mañana: solo novedades de ayer u hoy que no se mandaron', () => {
  const news = [
    { source: 'claude_code', date: '2026-12-11', title: 'Claude Code 2.1.346: hoy' },
    { source: 'anthropic_news', date: '2026-12-10', title: 'Ayer' },
    { source: 'claude_api', date: '2026-12-10', title: 'Ya mandada' },
    { source: 'claude_api', date: '2026-12-09', title: 'Anteayer' },
  ];
  const sent = [mod.newsKey(news[2])];
  assert.deepEqual(mod.freshNews(news, { today: '2026-12-11', sent }).map((n) => n.title), ['Claude Code 2.1.346: hoy', 'Ayer']);
  assert.equal(mod.freshNews(news, { today: '2026-12-11' }).length, 3);
});

test('recuerda lo mandado sin repetir y con tope', () => {
  const a = { source: 'claude_api', title: 'A' };
  const b = { source: 'claude_code', title: 'B' };
  assert.deepEqual(mod.rememberSent([mod.newsKey(a)], [a, b].map(mod.newsKey)), ['claude_api|A', 'claude_code|B']);
  const many = Array.from({ length: 400 }, (_, i) => ({ source: 'claude_api', title: String(i) }));
  assert.equal(mod.rememberSent([], many.map(mod.newsKey)).length, 300);
});

test('sin novedades nuevas no aparece la sección; si hay más de 4 lo avisa', () => {
  const d = demoDigest();
  assert.doesNotMatch(formatMorningMessage({ ...d, news: [] }), /Novedades/);
  const news = Array.from({ length: 6 }, (_, i) => ({ source: 'claude_api', date: '2026-12-11', title: `N${i}` }));
  assert.match(formatMorningMessage({ ...d, news }, { include: ['news'] }), /y 2 más en el dashboard/);
});

test('fecha de vencimiento: año de hoy o el que viene', () => {
  assert.equal(mod.dueDate('15/12', '2026-12-11'), '2026-12-15');
  assert.equal(mod.dueDate('05/01', '2026-12-11'), '2027-01-05');
  assert.equal(mod.dueDate(null, '2026-12-11'), null);
});

test('mensaje de la mañana: mails nuevos una sola vez y vencimientos hasta su fecha', () => {
  const today = '2026-12-11';
  const view = {
    mails: [
      { id: 'hoy', group: 'urgent', date: '2026-12-11T09:00:00Z' },
      { id: 'ayer', group: 'later', date: '2026-12-10T15:00:00Z' },
      { id: 'viejo', group: 'urgent', date: '2026-12-08T15:00:00Z' },
      { id: 'mandado', group: 'urgent', date: '2026-12-11T08:00:00Z' },
    ],
    dues: [
      { mailId: 'hoy', concept: 'Luz', amount: '$ 100', due: '20/12' },
      { mailId: 'ayer', concept: 'Sin fecha', amount: '$ 5', due: null },
    ],
    news: [],
  };
  const config = { include: ['urgent', 'later'], sentMails: ['mandado'], dues: [
    { mailId: 'guardado', concept: 'Gas', amount: '$ 50', due: '12/12', dueDate: '2026-12-12' },
    { mailId: 'vencido', concept: 'Agua', amount: '$ 9', due: '10/12', dueDate: '2026-12-10' },
    { mailId: 'hecho', concept: 'Tarjeta', amount: '$ 1', due: '30/12', dueDate: '2026-12-30' },
  ] };
  const { view: v, memory } = mod.prepareMorning(view, config, { today, hidden: new Set(['hecho']) });
  assert.deepEqual(v.mails.map((m) => m.id), ['hoy', 'ayer']);
  assert.deepEqual(v.dues.map((d) => d.concept), ['Luz', 'Sin fecha', 'Gas']);
  assert.deepEqual(memory.sentMails, ['hoy', 'ayer', 'mandado']);
  assert.deepEqual(memory.dues.map((d) => d.mailId), ['hoy', 'guardado']); // los que tienen fecha y no vencieron

  // A la mañana siguiente: los mails ya no vuelven, el vencimiento con fecha sí
  const next = mod.prepareMorning({ mails: view.mails, dues: [], news: [] }, { ...config, ...memory }, { today: '2026-12-12' });
  assert.deepEqual(next.view.mails, []);
  assert.deepEqual(next.view.dues.map((d) => d.concept), ['Luz', 'Gas']);
});

test('un usuario solo vincula o desvincula su Telegram; el resto lo maneja un admin', () => {
  for (const action of ['link', 'check', 'unlink']) assert.equal(canEditTelegram('user', action), true);
  assert.equal(canEditTelegram('user', 'test'), false);
  assert.equal(canEditTelegram('user', undefined), false); // guardar días y contenido
  assert.equal(canEditTelegram('admin', 'test'), true);
  assert.equal(canEditTelegram('admin', undefined), true);
});

test('el resumen semanal trae solo la agenda por día y los cumpleaños', () => {
  const { formatWeeklyMessage } = mod;
  const text = formatWeeklyMessage(demoDigest());
  assert.match(text, /^<b>SEMANA \d{1,2}( de [A-Z][a-z]+)?-\d{1,2} de [A-Z][a-z]+<\/b>\n\n📅 <b>Agenda<\/b>\n<b>Lun \d{1,2}<\/b>/);
  assert.match(text, /<b>Dom \d{1,2}<\/b>/);
  assert.match(text, /Comité de producto/);
  assert.match(text, /<b>Cumpleaños<\/b>\n• \S{3} \d{1,2} · Sofía Ruiz \(34\)/);
  assert.doesNotMatch(text, /Agenda<\/b>[^🎂]*Cumple de/); // el cumple no se repite en la agenda
  assert.doesNotMatch(text, /📊|semana pasada|Vencimientos|Mails urgentes|Novedades/);
  assert.ok(text.length <= MAX_LENGTH);
});

test('los días sin eventos dicen «Libre»', () => {
  const { formatWeeklyMessage } = mod;
  const week = { start: '2026-12-14', days: Array.from({ length: 7 }, (_, i) => ({ day: `2026-12-${14 + i}`, events: [] })) };
  const text = formatWeeklyMessage({ day: '2026-12-14', week });
  assert.match(text, /^<b>SEMANA 14-20 de Diciembre<\/b>/);
  assert.match(text, /<b>Mié 16<\/b>\n• Libre/);
  assert.doesNotMatch(text, /Cumpleaños/);
});

test('el título cruza de mes cuando la semana lo hace', () => {
  const { formatWeeklyMessage } = mod;
  const week = { start: '2026-12-28', days: [] };
  assert.match(formatWeeklyMessage({ week }), /^<b>SEMANA 28 de Diciembre-3 de Enero<\/b>/);
});

test('el semanal sale los lunes y viene activado aunque la configuración sea vieja', () => {
  const { isMonday, wantsWeekly } = mod;
  assert.equal(isMonday('2026-12-14'), true);
  assert.equal(isMonday('2026-12-15'), false);
  assert.equal(wantsWeekly({}), true);
  assert.equal(wantsWeekly({ weekly: false }), false);
  assert.equal(parseConfig({ enabled: false, days: 'all', include: [], weekly: false }).config.weekly, false);
  assert.equal(parseConfig({ enabled: false, days: 'all', include: [] }).config.weekly, true);
  assert.equal(publicConfig({ ...DEFAULT_CONFIG, weekly: undefined }).weekly, true);
});

test('el aviso al admin lista los usuarios que fallaron y no sale si todo anduvo', () => {
  const { formatCronAlert } = mod;
  assert.equal(formatCronAlert([{ user: 1, ok: true, telegram: 'sent' }, { user: 2, ok: true, telegram: 'skip' }], '2026-12-11'), null);
  const text = formatCronAlert([
    { user: 1, ok: true, telegram: 'sent' },
    { user: 2, ok: false, error: 'Google API 401 <x>' },
    { user: 3, ok: true, telegram: 'failed' },
  ], '2026-12-11');
  assert.match(text, /Tarea diaria del 2026-12-11/);
  assert.match(text, /Fallaron 2 de 3 usuarios/);
  assert.match(text, /Usuario 2: no se armó el resumen \(Google API 401 &lt;x&gt;\)/);
  assert.match(text, /Usuario 3: no se mandó el Telegram/);
  assert.doesNotMatch(text, /Usuario 1/);
});
