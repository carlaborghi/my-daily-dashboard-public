# CLAUDE.md — My Daily Dashboard

Agente personal que todos los días arma un resumen de la agenda, los mails y las novedades de Anthropic, y lo muestra en un dashboard web y por Telegram. Qué hace cada parte y cómo ponerlo en marcha: ver `README.md`.

## Stack
- HTML, CSS y JS planos en `public/` (sin framework ni build). Funciones de Vercel en `api/`, lógica en `lib/`, Node 22 con ES modules.
- Front con módulos ES: `public/assets/app.js` solo carga el módulo de la página (`data-page` → `assets/js/pages/<pantalla>.js`). Lo común va en `assets/js/` (`core.js`: API, escape y fechas; `pieces.js`: piezas de Hoy y Semana; `session.js`: menú, salir, actualizar y `rerender()`; `telegram.js`; `user-admin.js`). Cada página registra sus propios listeners. `test/frontend-modules.test.js` controla imports y exports.
- Base: Supabase. Se usa solo desde el servidor con la service role (`lib/db.js`), nunca desde el navegador.
- En producción: https://<tu-dominio>.vercel.app. Cada merge a `main` se despliega solo.

## Comandos
- `npm test`: corre todos los tests (`node --test`). Correlos antes de proponer un commit. GitHub Actions también los corre en cada PR y en cada push a `main` (`.github/workflows/test.yml`).
- Hook de Claude Code (`.claude/hooks/git-guard.sh`, en `.claude/settings.json`): bloquea `git commit` y `git push` en `main` (salvo borrar ramas remotas) y corre `npm test` antes de cada commit; si falla, no deja commitear.
- Agentes del proyecto (`.claude/agents/`): `security-reviewer` revisa la seguridad del cambio antes de proponer un PR que toque `api/`, `lib/`, `public/`, `vercel.json` o `supabase/`; `prod-checker` revisa producción (deploy, errores de Vercel y respuestas) después de cada merge. Los dos solo leen.
- `npm run dev`: levanta el servidor local en http://localhost:3000 (usa `.env.local`, conectado a la base real).
- `DEMO=1 APP_PASSWORD=demo SESSION_SECRET=$(openssl rand -hex 32) npm run dev`: modo demo con datos de ejemplo, sin cuentas ni base.

## Límites que no se pueden pasar
- **Solo planes gratuitos** (Vercel Hobby, Supabase Free, APIs de Google sin facturación). Antes de sumar algo que pueda cobrar (la API de Claude, un upgrade de plan, crons extra, servicios pagos), avisar el costo y pedir OK.
- **Máximo 12 funciones en `api/`** (plan Hobby): cada `.js` cuenta como una, y hoy hay 11. Para un endpoint nuevo, sumar métodos (GET/POST/PATCH/DELETE) o acciones a un archivo existente, como hace `api/settings.js`. Lo controla `test/vercel-limits.test.js`. Paso a paso: skill `new-endpoint`.
- **Un solo cron diario** (`vercel.json`, 09:45 UTC = 06:45 en Buenos Aires). Vercel Hobby lo puede correr en cualquier momento de esa hora.
- **Los logs de Vercel Hobby duran 1 hora.** Lo que haga falta diagnosticar después (como el último envío de Telegram) se guarda en la base.

## Patrones del código
- **Endpoints:** envolverlos con `guard()` de `lib/http.js` (exige sesión, chequea el origen en los POST/DELETE y atrapa errores). Para lo que es solo de admin, `guard(handler, { admin: true })`. Para que un admin trabaje sobre otro usuario (`?user=<id>`), usar `targetUserId()`.
- **Datos por usuario:** toda consulta a la base filtra por `user_id`. Nadie ve datos de otro, salvo el admin desde Usuarios.
- **Fuentes de novedades nuevas:** seguir la skill `new-source` (parser puro con fixture, una sola clave en todos lados).
- **Fuentes que fallan:** si una fuente falla, las demás siguen. Cada una deja su estado en `digest.sources` (ver `collectDigest` en `lib/digest.js`).
- **Lógica pura y testeable:** separar el armado del resultado (`buildDigest`, `classify`, `formatMorningMessage`) de las llamadas a servicios. Los tests usan fixtures en `test/fixtures/`, nunca servicios reales.
- **Sin IA por ahora:** la priorización usa reglas fijas (`lib/priority.js`), y cada mail dice por qué quedó en su grupo. Claude se suma más adelante, con OK por el costo.
- **Solo lectura:** Google (scopes `*.readonly`) e iCloud (el buzón no marca mails como leídos). Nunca escribir en las cuentas de los usuarios.
- **Secretos:** tokens y contraseñas de app se guardan cifrados con `encrypt()` de `lib/crypto.js`, y las claves van en variables de entorno (ver `.env.example`).
- **Textos de la interfaz y comentarios en español rioplatense**, nombres en el código en inglés.

## Diseño
- Todas las páginas siguen el diseño estándar (skill `web-design`), con lila `#7c3aed` y modo claro/oscuro. Tokens en `public/assets/tokens.css`.
- La política de seguridad de `vercel.json` no deja usar scripts ni estilos inline, ni recursos de otros dominios: todo va en archivos de `public/assets/`.

## Base de datos (Supabase)
- Las migraciones van en `supabase/migrations/NNN_descripcion.sql`, numeradas en orden, dentro de `begin; … commit;`.
- Toda tabla nueva lleva `enable row level security` y ninguna política pública: solo la usa el servidor.
- Al sumar una migración, agregarla a la lista del paso 1 del README.
- El paso a paso completo (escribir, correr en prod, recargar el esquema y verificar) está en la skill del proyecto `supabase-migration` (`.claude/skills/supabase-migration/SKILL.md`).
- Decisión (2026-12-11): las migraciones en producción las corre Claude (`supabase db query --remote --yes -f <archivo>`) antes de abrir el PR, y después verifica que hayan quedado bien (por ejemplo, con una prueba dentro de `begin; … rollback;`). En el mismo paso hay que correr `notify pgrst, 'reload schema';`: si no, la API sigue sin ver las columnas nuevas y prod falla.
- Los resúmenes y estados de mails se borran solos a los 14 días (`KEEP_DAYS` en `lib/refresh.js`).

## Decisiones
- Decisión (2026-12-08): hosting en Vercel y base en Supabase, login con mail y contraseña propios (no con Google), y sin IA al principio.
- Decisión (2026-12-09): Outlook queda descartado (una cuenta personal necesita Azure pago). No volver a proponerlo.
- Decisión (2026-12-11): Telegram reemplaza a WhatsApp (CallMeBot), con un bot propio, sin webhook y gratis. No volver a CallMeBot.
- Decisión (2026-12-11): las «Novedades» combinan tres fuentes (blog de Anthropic, release notes de la API de Claude y changelog de Claude Code), sin login y sin IA (`lib/news.js`).

## PRs
- Si hay un PR abierto que toca los mismos archivos, sacar la rama nueva de la rama de ese PR (y avisarlo), no de `main`, para evitar conflictos.
