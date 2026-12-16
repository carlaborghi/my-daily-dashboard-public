// Protege todo el sitio con la sesión (Vercel Routing Middleware).
import { next } from '@vercel/functions';
import { isAuthed, isPublicPath } from './lib/auth.js';

export const config = { matcher: '/((?!favicon.ico).*)' };

export default async function middleware(request) {
  const { pathname } = new URL(request.url);
  if (isPublicPath(pathname) || (await isAuthed(request))) return next();
  if (pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ error: 'Tenés que iniciar sesión.' }), { status: 401, headers: { 'content-type': 'application/json' } });
  }
  return Response.redirect(new URL('/login.html', request.url), 302);
}
