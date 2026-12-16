// Contraseñas de los usuarios: se guardan como hash scrypt con sal, nunca en texto.
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';

const N = 16384, R = 8, P = 1, LEN = 64;
export const MIN_LENGTH = 10;
// Tope de largo: una contraseña gigante haría trabajar de más a scrypt en cada intento
export const MAX_LENGTH = 200;

const derive = (password, salt, n = N, r = R, p = P) =>
  new Promise((ok, fail) => scrypt(password.normalize('NFKC'), salt, LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? fail(err) : ok(key))));

/** Devuelve "scrypt$N$r$p$sal$hash" (base64url). `min` solo se baja para la contraseña que ya existía (APP_PASSWORD). */
export async function hashPassword(password, { min = MIN_LENGTH } = {}) {
  if (typeof password !== 'string' || !password || password.length < min) throw new Error(`La contraseña tiene que tener al menos ${MIN_LENGTH} caracteres.`);
  if (password.length > MAX_LENGTH) throw new Error(`La contraseña puede tener hasta ${MAX_LENGTH} caracteres.`);
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Contraseña temporal fácil de dictar (sin letras ni números que se confundan): "xxxx-xxxx-xxxx". */
export function tempPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(12);
  const chars = [...bytes].map((b) => abc[b % abc.length]).join('');
  return chars.match(/.{4}/g).join('-');
}

// Hash de relleno: se compara igual cuando el mail no existe, para no delatar qué cuentas hay por el tiempo de respuesta.
let dummy;
const dummyHash = async () => (dummy ??= await hashPassword('relleno-que-nunca-coincide'));

/** Compara la contraseña con el hash guardado. Sin hash (cuenta inexistente) siempre da false, pero tarda lo mismo. */
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || !password || password.length > MAX_LENGTH) return false;
  const target = stored || (await dummyHash());
  const [algo, n, r, p, salt, hash] = target.split('$');
  if (algo !== 'scrypt' || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const key = await derive(password, Buffer.from(salt, 'base64url'), +n, +r, +p);
  return Boolean(stored) && key.length === expected.length && timingSafeEqual(key, expected);
}
