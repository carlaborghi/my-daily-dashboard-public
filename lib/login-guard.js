// Frena a quien intenta adivinar una contraseña: después de MAX_FAILS intentos fallidos
// bloquea esa cuenta LOCK_MINUTES minutos. El estado se guarda en la tabla users
// (failed_logins y locked_until), así vale para todas las instancias del servidor.
export const MAX_FAILS = 5;
export const LOCK_MINUTES = 15;

/** Minutos que faltan para desbloquear, o 0 si no está bloqueado. */
export function lockedMinutes(state, now = Date.now()) {
  const until = state?.lockedUntil ? Date.parse(state.lockedUntil) : 0;
  return until > now ? Math.ceil((until - now) / 60000) : 0;
}

/** Suma un intento fallido; al llegar al máximo, bloquea y reinicia el contador. */
export function registerFailure(state, now = Date.now()) {
  const fails = (lockedMinutes(state, now) ? 0 : state?.fails || 0) + 1;
  if (fails >= MAX_FAILS) return { fails: 0, lockedUntil: new Date(now + LOCK_MINUTES * 60000).toISOString() };
  return { fails, lockedUntil: null };
}

// Además, freno por conexión (IP): quien prueba contraseñas contra muchas cuentas distintas
// queda frenado aunque no llegue a bloquear ninguna. Se guarda en la tabla login_attempts.
export const IP_MAX_FAILS = 20;
export const IP_WINDOW_MINUTES = 15;

/** Desde cuándo se cuentan los intentos fallidos de una conexión (ISO). */
export const ipWindowStart = (now = Date.now()) => new Date(now - IP_WINDOW_MINUTES * 60000).toISOString();
