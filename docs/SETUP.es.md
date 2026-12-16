# Puesta en marcha de My Daily Dashboard


## 1. Supabase
1. Creá un proyecto nuevo en [supabase.com](https://supabase.com).
2. En **SQL Editor**, pegá y corré `supabase/migrations/001_init.sql`, después `002_users.sql`, `003_multiple_accounts.sql` (varias cuentas de Google y etiquetas) `004_security.sql` (cierre de sesiones, freno de intentos por conexión y permisos mínimos) y `005_not_urgent_rule.sql` (regla «Nunca urgente»).
3. En **Project Settings → API**, copiá la *Project URL* y la *service_role key* (es secreta: solo va en variables de entorno).

## 2. Google Cloud
1. En [console.cloud.google.com](https://console.cloud.google.com), creá un proyecto.
2. **APIs y servicios → Biblioteca:** habilitá *Google Calendar API* y *Gmail API*.
3. **Pantalla de consentimiento de OAuth:** tipo *Externo*, completá nombre y tu mail, agregá los permisos `calendar.readonly` y `gmail.readonly`, y sumate como usuario de prueba.
4. Pasá la app a **En producción** (sin verificar). Si queda en *Prueba*, Google pide reconectar cada 7 días. Al conectar vas a ver el aviso "Google no verificó esta app": es esperable porque es tu propia app; tocá *Configuración avanzada → Ir a My Daily Dashboard*.
5. **Credenciales → Crear credenciales → ID de cliente OAuth → Aplicación web.** En *URI de redireccionamiento autorizados* agregá:
   - `http://localhost:3000/api/google/callback`
   - `https://<tu-dominio-de-vercel>/api/google/callback` (cuando lo tengas)

## 3. iCloud (opcional)
1. Entrá a [account.apple.com](https://account.apple.com) → **Inicio de sesión y seguridad → Contraseñas de app** y generá una (por ejemplo, "My Daily Dashboard"). Necesitás tener activada la verificación en dos pasos.
2. En el dashboard, andá a **Ajustes → Conectar iCloud** y cargá tu Apple ID (el mail con el que entrás a iCloud) y la contraseña de app. Se prueban antes de guardarse y quedan cifradas en Supabase, como el acceso de Google.
3. El mail entra con la parte antes del @ (Apple lo pide así). Si tu dirección de iCloud Mail no coincide con esa parte de tu Apple ID, cargá la variable `ICLOUD_MAIL_USER` con lo que va antes de `@icloud.com`.
4. Para quitar el acceso, tocá **Desconectar** en Ajustes y revocá la contraseña de app en account.apple.com.

## 3b. Telegram (opcional, gratis)
El resumen de la mañana puede llegar por Telegram con un bot propio. No hace falta tener la compu prendida: lo manda la tarea programada de Vercel cuando arma el resumen (entre las 6 y las 7).
1. En Telegram, hablale a [@BotFather](https://t.me/BotFather), mandale `/newbot` y elegí un nombre y un usuario para el bot. Te da un token.
2. Cargá el token en la variable `TELEGRAM_BOT_TOKEN` (en Vercel y en `.env.local`). No lo subas a git.
3. En el dashboard, andá a **Usuarios → (tu usuario) → Notificaciones** y tocá **Vincular Telegram → Abrir Telegram**. En el chat del bot tocá **Iniciar**, volvé y tocá **Ya lo inicié**. El bot te manda un mensaje de bienvenida.
4. Tildá **Mandarle el resumen del día**, guardá y tocá **Mandar una prueba**. En **Último envío** ves si el resumen de la mañana salió o por qué falló.

En el mensaje solo va lo nuevo: los mails y las novedades de ayer y hoy que todavía no se mandaron. Los vencimientos con fecha se recuerdan todas las mañanas hasta que vencen, salvo que el mail se marque como hecho o se posponga. El dashboard no cambia.

El bot no usa webhook: el vínculo se confirma leyendo los mensajes recientes del bot (Telegram los guarda 24 horas).

## 4. Variables de entorno
Copiá `.env.example` como `.env.local` y completalo. Los secretos aleatorios se generan con `openssl rand -hex 32`.

**Primer ingreso del admin:** la migración `002_users.sql` crea el admin sin mail ni contraseña. Cargá `ADMIN_EMAIL` (tu mail) y `APP_PASSWORD` (la contraseña con la que entrabas hasta ahora) y entrá con esos dos datos: en ese momento quedan guardados como tu usuario. Después `APP_PASSWORD` ya no se usa y la podés borrar.

## 5. Probar en local
```bash
npm install
npm run dev        # http://localhost:3000
```
Entrá con tu mail y tu contraseña, andá a **Ajustes → Conectar Google** y listo.

Para ver la interfaz con datos de ejemplo, sin cuentas: `DEMO=1 APP_PASSWORD=demo SESSION_SECRET=$(openssl rand -hex 32) npm run dev` (entrá con cualquier mail y la contraseña `demo`).

## 6. Tests
```bash
npm test
```

## 7. Deploy en Vercel
Importá el repo en Vercel, cargá las mismas variables de entorno (con `APP_URL` = tu dominio de Vercel) y agregá la URI de redireccionamiento de producción en Google Cloud. La tarea diaria se activa sola con `vercel.json`.

