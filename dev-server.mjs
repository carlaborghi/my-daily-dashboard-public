// Servidor local para probar sin Vercel: sirve las páginas, corre /api/* y aplica el mismo login que el middleware.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
// .env.local manda sobre variables que ya tenga la terminal (por ejemplo, de otro proyecto).
// En modo demo no se carga: usa solo datos de ejemplo.
if (process.env.DEMO !== '1' && existsSync(join(root, '.env.local'))) Object.assign(process.env, parseEnv(readFileSync(join(root, '.env.local'), 'utf8')));
const { isAuthed, isPublicPath } = await import('./lib/auth.js');

const PORT = Number(process.env.PORT || 3000);
let demoNews = { enabled: true, maxDays: 5 }; // modo demo: novedades prendidas o apagadas
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };

async function toRequest(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  return new Request(`http://localhost:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
}

async function send(res, response) {
  const headers = {};
  response.headers.forEach((v, k) => { headers[k] = v; });
  const cookies = response.headers.getSetCookie?.() || [];
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}

createServer(async (req, res) => {
  try {
    const request = await toRequest(req);
    const { pathname } = new URL(request.url);

    if (!isPublicPath(pathname) && !(await isAuthed(request))) {
      if (pathname.startsWith('/api/')) return send(res, Response.json({ error: 'Tenés que iniciar sesión.' }, { status: 401 }));
      return send(res, Response.redirect(`http://localhost:${PORT}/login.html`, 302));
    }

    if (pathname.startsWith('/api/') && process.env.DEMO === '1' && pathname !== '/api/login') {
      // Modo demo: datos de ejemplo, no toca Google ni Supabase
      const demo = await import('./test/fixtures/demo.js');
      const data = { '/api/today': demo.demoDigest, '/api/settings': demo.demoSettings, '/api/rules': demo.demoRules, '/api/users': demo.demoUsers }[pathname];
      const userId = Number(new URL(request.url).searchParams.get('id'));
      if (req.method === 'GET' && pathname === '/api/users' && userId) return send(res, Response.json({ user: demo.demoUsers().users.find((u) => u.id === userId) }));
      if (req.method === 'PATCH' && pathname === '/api/users') return send(res, Response.json({ password: 'demo-abcd-efgh' }));
      if (req.method === 'POST' && pathname === '/api/users') return send(res, Response.json({ user: { id: Date.now(), active: true, mustChangePassword: true, connections: [], ...(await request.json()) } }));
      // Las preferencias de novedades se recuerdan mientras corre el servidor, para ver Hoy y Semana con o sin ellas
      if (req.method === 'POST' && pathname === '/api/settings') {
        const body = await request.json();
        if (body.news) demoNews = body.news;
        return send(res, Response.json({ ok: true, news: demoNews }));
      }
      if (req.method === 'GET' && pathname === '/api/settings') return send(res, Response.json({ ...data(), news: demoNews }));
      const week = new URL(request.url).searchParams.get('week');
      if (req.method === 'GET' && pathname === '/api/today' && week !== null) {
        const { parseWeek } = await import('./lib/digest.js');
        const asked = parseWeek(week, new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }));
        await new Promise((r) => setTimeout(r, 600)); // como si esperara a Google e iCloud
        return send(res, asked ? Response.json(demo.demoWeek(asked)) : Response.json({ error: 'Esa semana no está disponible.' }, { status: 400 }));
      }
      if (req.method === 'GET' && pathname === '/api/today') {
        const d = data();
        const from = new Date(Date.now() - demoNews.maxDays * 864e5).toISOString().slice(0, 10);
        return send(res, Response.json({ ...d, newsPrefs: demoNews, news: demoNews.enabled ? (d.news || []).filter((n) => n.date >= from) : [] }));
      }
      if (req.method === 'GET' && data) return send(res, Response.json(data()));
      if (req.method === 'POST' && pathname === '/api/rules') return send(res, Response.json({ rule: { id: Date.now(), ...(await request.json()) } }));
      return send(res, Response.json({ ok: true }));
    }

    if (pathname.startsWith('/api/')) {
      const file = join(root, normalize(pathname).replace(/\/$/, '') + '.js');
      if (!file.startsWith(join(root, 'api')) || !existsSync(file)) return send(res, Response.json({ error: 'No existe.' }, { status: 404 }));
      const mod = await import(pathToFileURL(file).href + `?t=${Date.now()}`);
      const handler = mod[req.method];
      if (!handler) return send(res, Response.json({ error: 'Método no permitido.' }, { status: 405 }));
      return send(res, await handler(request));
    }

    let path = pathname === '/' ? '/index.html' : pathname;
    const pub = join(root, 'public');
    const file = join(pub, normalize(path));
    if (!file.startsWith(pub) || !(await stat(file).catch(() => null))?.isFile()) return send(res, new Response('No encontrado', { status: 404 }));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch (err) {
    console.error(err);
    res.writeHead(500).end('Error');
  }
}).listen(PORT, () => console.log(`My Daily Dashboard en http://localhost:${PORT}`));
