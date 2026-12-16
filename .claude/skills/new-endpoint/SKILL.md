---
name: new-endpoint
description: Crear o ampliar un endpoint de la API de My Daily Dashboard (carpeta api/, funciones de Vercel) sin pasar el límite de 12 funciones del plan Hobby y con sesión, permisos y datos por usuario bien resueltos. Usar siempre que haga falta que la página le pida o mande algo nuevo al servidor.
---

# Endpoint nuevo (My Daily Dashboard)

## 1. ¿Archivo nuevo o método en uno existente?

- **Primero, sumar a un archivo existente.** Vercel Hobby permite hasta **12 funciones** y cada `.js` de `api/` cuenta como una (hoy hay 11; lo controla `test/vercel-limits.test.js`).
  - Otro método HTTP en el archivo del mismo tema: `GET`, `POST`, `PATCH`, `DELETE` (ver `api/rules.js`).
  - O una acción dentro del cuerpo del `POST`, como hace `api/settings.js` (`telegramAction`, `account`, `news`).
- Archivo nuevo solo si no encaja en ninguno y queda lugar. Si llevaría a 12, avisar a Carla antes: es el último lugar libre.

## 2. Forma del handler

```js
import { guard, json, body, targetUserId } from '../lib/http.js';

// <qué hace, en una línea> (del usuario, o de ?user=<id> si es admin).
export const POST = guard(async (request, me) => {
  const uid = await targetUserId(request, me);
  if (uid instanceof Response) return uid;
  const data = await body(request);
  // validar todo lo que llega: tipo, largo, valores permitidos
  if (!valido) return json({ error: '<qué corregir, en español rioplatense>' }, 400);
  return json({ ok: true });
});
```

- **Siempre `guard()`**: exige sesión, frena la contraseña temporal, chequea el origen en lo que no es GET y atrapa errores (el usuario ve un mensaje genérico, el detalle va al log).
- Solo admins: `guard(handler, { admin: true })`.
- Para que un admin trabaje sobre otro usuario: `targetUserId()`. Nunca leer `user_id` del cuerpo del pedido.
- **Toda consulta filtra por `user_id`** (funciones de `lib/db.js`). Si hace falta una consulta nueva, va en `lib/db.js`.
- La lógica que se pueda separar va en `lib/` como función pura, con tests en `test/`.
- Mensajes de error y comentarios en español rioplatense; nombres en inglés.
- Nada de secretos en la respuesta: los tokens se guardan cifrados con `encrypt()` y nunca vuelven al navegador.
- Endpoints sin sesión (como el cron) no usan `guard`: tienen que validar su propio secreto con `safeEqual` (ver `api/cron/daily.js`).

## 3. Del lado de la página

- Llamar con el helper `api()` de `public/assets/app.js` (manda JSON y muestra los errores); para lo que es por usuario, `forUser('/api/...')`.
- La política de seguridad (`vercel.json`) solo deja `connect-src 'self'`: no se puede llamar a otros dominios desde el navegador; eso va por el servidor.
- Si el modo demo usa el endpoint, sumar la respuesta de ejemplo en `dev-server.mjs` (bloque `DEMO === '1'`).
- Si guarda datos nuevos en la base, usar la skill `supabase-migration`.

## 4. Verificar

1. `npm test` (incluye el límite de funciones).
2. Modo demo o `npm run dev`, y abrirlo en Chrome para probar el flujo de punta a punta.
3. Probar los casos de error: sin sesión (401), usuario común en algo de admin (403), datos inválidos (400).
4. Después del merge, confirmar que prod responde y mirar los errores de Vercel si algo falla.
