import "server-only";

import { query } from "./db";

// Small owner switches stored in crm_settings (key → value).
//   listen_in = "on": calls from the dialer go through a Twilio conference
//   room so others can listen in (owner, Dec 16 2026). Off by default; when
//   off, calls connect directly like before.

export async function getSetting(key: string): Promise<string | null> {
  const rows = await query<{ value: string }>(`SELECT value FROM crm_settings WHERE key = $1`, [key]);
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string) {
  await query(
    `INSERT INTO crm_settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now()`,
    [key, value]
  );
}

export async function listenInEnabled(): Promise<boolean> {
  return (await getSetting("listen_in").catch(() => null)) === "on";
}
