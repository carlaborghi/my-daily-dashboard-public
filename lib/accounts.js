// Cuentas conectadas de un usuario, listas para pedirles eventos y mails. Las usan el resumen del día y las otras semanas (anteriores y futuras).
import { accessTokenFrom, listEvents, listMails, listMailsBetween } from './google.js';
import { listIcloudEvents, listIcloudMails, listIcloudMailsBetween, icloudConfig } from './icloud.js';
import { getConnections } from './db.js';

// Cada mail y evento queda marcado con la cuenta de la que vino (para mostrar su etiqueta)
const withAccount = (email) => (items) => items.map((x) => ({ ...x, accountEmail: email }));

const boxesWithAccount = (email) => ({ sent, received, limited }) => ({ sent: withAccount(email)(sent), received: withAccount(email)(received), limited });

/** Una cuenta de Google: si Google rechaza el acceso, sus fuentes quedan con error y las demás siguen. */
async function googleAccount(conn) {
  const keys = { calendarKey: `google_calendar:${conn.email}`, mailKey: `gmail:${conn.email}` };
  let token = null;
  try {
    token = await accessTokenFrom(conn.refreshToken);
  } catch {
    return { ...keys, client: null, error: `Google rechazó la conexión de ${conn.email}: volvé a conectarla desde Ajustes` };
  }
  return {
    ...keys,
    client: {
      listEvents: (from, to) => listEvents(token, from, to).then(withAccount(conn.email)),
      listMails: () => listMails(token, { email: conn.email }).then(withAccount(conn.email)),
      listMailsBetween: (from, to) => listMailsBetween(token, from, to, { email: conn.email }).then(boxesWithAccount(conn.email)),
    },
  };
}

/** Todas las cuentas del usuario. Devuelve { accounts, emails: { google: [...], icloud } }. */
export async function loadAccounts(userId) {
  const [googleConns, icloudConns] = await Promise.all([getConnections(userId, 'google'), getConnections(userId, 'icloud')]);
  const accounts = await Promise.all(googleConns.map(googleAccount));

  // iCloud se suma solo si está conectado desde Ajustes
  const icloud = icloudConfig(icloudConns[0]);
  if (icloud) {
    accounts.push({
      calendarKey: 'icloud_calendar',
      mailKey: 'icloud_mail',
      client: {
        listEvents: (from, to) => listIcloudEvents(icloud, from, to).then(withAccount(icloud.email)),
        listMails: () => listIcloudMails(icloud).then(withAccount(icloud.email)),
        listMailsBetween: (from, to) => listIcloudMailsBetween(icloud, from, to).then(boxesWithAccount(icloud.email)),
      },
    });
  }
  return { accounts, emails: { google: googleConns.map((c) => c.email), icloud: icloud?.email || null } };
}
