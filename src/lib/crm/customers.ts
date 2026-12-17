import "server-only";

import { CHECKIN_NOTE_IDS, CUSTOMER_STATUSES, customerStatusLabel, needsCallTime, needsCloseAmount, type Actor, type CustomerStatusId, type Lead } from "./constants";
import { query } from "./db";
import { getLead, leadFromRow, type LeadRow } from "./leads";

// Customers board (owner, Nov 24 2026). Every closed lead lands here in
// "Closed · Base44", owned by whoever closed it. 7 days after the sale it
// moves itself to Check-in and Slack + Discord get a ping, so the closer
// calls with the 7-day check-in script and books a strategy call for the
// mid-ticket (group coaching) or high-ticket (1-on-1) program. Not interested
// comes back to Check-in 14 days later, with another ping.
export const CHECKIN_AFTER_DAYS = 7;
export const RETRY_AFTER_DAYS = 14;

export async function listCustomers(): Promise<Lead[]> {
  await moveDueCheckins().catch((e) => console.error("Customer check-ins failed", e));
  await sendCallReminders().catch((e) => console.error("Call reminders failed", e));
  const rows = await query<LeadRow>(
    `SELECT * FROM crm_leads WHERE cust_status IS NOT NULL ORDER BY coalesce(cust_moved_at, closed_at, updated_at) DESC`
  );
  return rows.map(leadFromRow);
}

export class NotACustomerError extends Error {}

export type CustomerSale = { price: number; cash: number; split: string | null };

// Moves a customer to another column. Not interested schedules the next
// check-in 14 days out; Closed · Base44 schedules one 7 days out; every other
// column has none. Mid- and High-ticket call booked need the call's time
// (`call`, owner Dec 16 2026); it can also be changed while staying put.
// Check-in, No answer, Not interested and Base44 clear it; the closed
// columns keep it. Mid- and High-ticket closed need the `sale`: total price
// and cash collected, split optional (owner, Dec 16 2026); leaving the closed
// columns clears it.
export async function setCustomerStatus(
  id: string,
  to: CustomerStatusId,
  actor: Actor,
  call: { at: string; timeZone: string } | null = null,
  sale: CustomerSale | null = null
): Promise<Lead | null> {
  const current = await getLead(id);
  if (!current) return null;
  if (!current.customerStatus) throw new NotACustomerError("This lead isn't on the Customers board.");
  if (needsCallTime(to) && !call) throw new NotACustomerError("Pick the date and time of the call.");
  if (needsCloseAmount(to) && !sale) throw new NotACustomerError("Enter the total price and the cash collected.");
  if (current.customerStatus === to && !call && !sale) return current;
  const days = to === "not_interested" ? RETRY_AFTER_DAYS : to === "base44" ? CHECKIN_AFTER_DAYS : null;
  const clear = ["base44", "checkin", "no_answer", "not_interested"].includes(to);
  const moving = current.customerStatus !== to;
  const rows = await query<LeadRow>(
    `UPDATE crm_leads
     SET cust_status = $2,
         cust_next_at = CASE WHEN NOT $7 THEN cust_next_at WHEN $3::int IS NULL THEN NULL ELSE now() + $3::int * interval '1 day' END,
         cust_moved_at = CASE WHEN $7 THEN now() ELSE cust_moved_at END,
         cust_call_at = CASE WHEN $4::timestamptz IS NOT NULL THEN $4::timestamptz WHEN $6 THEN NULL ELSE cust_call_at END,
         cust_call_tz = CASE WHEN $4::timestamptz IS NOT NULL THEN $5 WHEN $6 THEN NULL ELSE cust_call_tz END,
         cust_close_price = CASE WHEN $8::numeric IS NOT NULL THEN $8::numeric
                                 WHEN $2 IN ('mid_closed', 'high_closed') THEN cust_close_price ELSE NULL END,
         cust_cash_collected = CASE WHEN $8::numeric IS NOT NULL THEN $9::numeric
                                    WHEN $2 IN ('mid_closed', 'high_closed') THEN cust_cash_collected ELSE NULL END,
         cust_payment_split = CASE WHEN $8::numeric IS NOT NULL THEN $10::text
                                   WHEN $2 IN ('mid_closed', 'high_closed') THEN cust_payment_split ELSE NULL END,
         cust_closed_by_id = CASE WHEN $2 IN ('mid_closed', 'high_closed')
                                  THEN CASE WHEN $7 OR cust_closed_by_id IS NULL THEN $11 ELSE cust_closed_by_id END ELSE NULL END,
         cust_closed_by_name = CASE WHEN $2 IN ('mid_closed', 'high_closed')
                                    THEN CASE WHEN $7 OR cust_closed_by_id IS NULL THEN $12 ELSE cust_closed_by_name END ELSE NULL END,
         cust_closed_at = CASE WHEN $2 IN ('mid_closed', 'high_closed')
                               THEN CASE WHEN $7 OR cust_closed_at IS NULL THEN now() ELSE cust_closed_at END ELSE NULL END,
         cust_call_reminded_at = CASE WHEN $4::timestamptz IS NOT NULL THEN NULL ELSE cust_call_reminded_at END,
         -- No-show (owner, Dec 16 2026): remember which booked call they missed;
         -- moving out of No-show clears it.
         cust_noshow_from = CASE WHEN $2 <> 'no_show' THEN NULL
                                 WHEN cust_status IN ('mid_call', 'high_call') THEN cust_status
                                 ELSE cust_noshow_from END,
         updated_at = now()
     WHERE id = $1 RETURNING *`,
    [id, to, days, call?.at ?? null, call?.timeZone ?? null, clear, moving,
     sale?.price ?? null, sale?.cash ?? null, sale?.split || null, actor.id, actor.name]
  );
  await query(
    `INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
     VALUES ($1, 'customer', $2::jsonb, $3, $4)`,
    [
      id,
      JSON.stringify({ from: current.customerStatus, to, ...(call ? { callAt: call.at, callTz: call.timeZone } : {}), ...(sale ? { price: sale.price, cash: sale.cash, ...(sale.split ? { split: sale.split } : {}) } : {}) }),
      actor.id,
      actor.name,
    ]
  );
  return rows[0] ? leadFromRow(rows[0]) : null;
}

// Saves the check-in notes (only known fields, trimmed; an empty field is
// removed). Changes one field at a time so two people typing in different
// fields don't overwrite each other.
export async function setCustomerNotes(id: string, notes: Record<string, unknown>): Promise<Lead | null> {
  const set: Record<string, string> = {};
  const drop: string[] = [];
  for (const [key, value] of Object.entries(notes)) {
    if (!CHECKIN_NOTE_IDS.includes(key) || typeof value !== "string") continue;
    const v = value.trim().slice(0, 4000);
    if (v) set[key] = v;
    else drop.push(key);
  }
  const rows = await query<LeadRow>(
    `UPDATE crm_leads SET cust_notes = (coalesce(cust_notes, '{}'::jsonb) - $3::text[]) || $2::jsonb, updated_at = now()
     WHERE id = $1 AND cust_status IS NOT NULL RETURNING *`,
    [id, JSON.stringify(set), drop]
  );
  return rows[0] ? leadFromRow(rows[0]) : null;
}

let lastSweep = 0;

// Customers whose 7 days (after the sale) or 14 days (after Not interested)
// are up move to Check-in, and Slack + Discord hear about it. SKIP LOCKED
// keeps two servers from moving (and announcing) the same customer.
export async function moveDueCheckins(force = false) {
  if (!force && Date.now() - lastSweep < 60_000) return;
  lastSweep = Date.now();
  const moved = await query<{ id: string; name: string; from_status: string; claimed_by_name: string | null }>(
    `WITH due AS (
       SELECT id, cust_status FROM crm_leads
       WHERE cust_status IN ('base44', 'not_interested') AND cust_next_at <= now()
       FOR UPDATE SKIP LOCKED
     ), moved AS (
       UPDATE crm_leads l
       SET cust_status = 'checkin', cust_next_at = NULL, cust_moved_at = now(), updated_at = now()
       FROM due WHERE l.id = due.id
       RETURNING l.id, l.name, l.claimed_by_name, due.cust_status AS from_status
     ), logged AS (
       INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
       SELECT id, 'customer', jsonb_build_object('from', from_status, 'to', 'checkin', 'auto', 'yes'), 'system', 'CRM'
       FROM moved
     )
     SELECT id, name, from_status, claimed_by_name FROM moved`
  );
  if (moved.length) await announceCheckins(moved);
}

const slackText = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// One Slack + one Discord message per sweep, listing everyone who moved.
// CUSTOMER_*_WEBHOOK_URL send them to their own channel; otherwise they go
// where new opt-ins are posted. Best effort: a failed post never blocks.
async function announceCheckins(moved: { name: string; from_status: string; claimed_by_name: string | null }[]) {
  const line = (m: (typeof moved)[number]) =>
    `${m.name || "A customer"}${m.claimed_by_name ? ` (${m.claimed_by_name})` : ""}${
      m.from_status === "not_interested" ? " · 14-day retry" : " · 7 days since Base44"
    }`;
  const lines = moved.slice(0, 25).map(line);
  if (moved.length > 25) lines.push(`…and ${moved.length - 25} more`);
  const title = `📞 ${moved.length === 1 ? "1 customer" : `${moved.length} customers`} moved to ${customerStatusLabel("checkin")}`;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.brandacquisition.co").replace(/\/$/, "");

  const slack = process.env.CUSTOMER_SLACK_WEBHOOK_URL || process.env.SLACK_FREE_COURSE_WEBHOOK_URL;
  const discord = process.env.CUSTOMER_DISCORD_WEBHOOK_URL || process.env.DISCORD_FREE_COURSE_WEBHOOK_URL;
  await Promise.all([
    slack
      ? fetch(slack, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: `<!channel> ${title}`,
            blocks: [
              { type: "section", text: { type: "mrkdwn", text: `<!channel> *${slackText(title)}*` } },
              { type: "section", text: { type: "mrkdwn", text: lines.map((l) => `• ${slackText(l)}`).join("\n") } },
              { type: "context", elements: [{ type: "mrkdwn", text: `<${site}/crm|Open the CRM> → Customers and call them.` }] },
            ],
          }),
        }).catch((e) => console.error("Slack check-in post failed", e))
      : null,
    discord
      ? fetch(discord, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            embeds: [
              {
                title,
                description: `${lines.map((l) => `• ${l}`).join("\n")}\n\nOpen the CRM → Customers and call them.`.slice(0, 4000),
                color: 0x16a34a,
                timestamp: new Date().toISOString(),
              },
            ],
          }),
        }).catch((e) => console.error("Discord check-in post failed", e))
      : null,
  ]);
}

export const CUSTOMER_COLUMNS = CUSTOMER_STATUSES;

// ---- Strategy call reminders (owner, Dec 16 2026) -------------------------
// About 15 minutes before a Mid/High-ticket strategy call (cust_call_at), the
// team channel gets a ping naming the closer, and the customer gets a text
// from the CRM's Twilio number. Runs from the CRM's regular refreshes (board,
// Customers, Dashboard), at most once a minute; SKIP LOCKED + reminded_at
// make sure each call is reminded once. Calls more than 5 minutes past are
// skipped (e.g. nobody had the CRM open).
export const REMIND_BEFORE_MINUTES = 15;
let lastReminderSweep = 0;

export async function sendCallReminders(force = false) {
  if (!force && Date.now() - lastReminderSweep < 60_000) return;
  lastReminderSweep = Date.now();
  const due = await query<{
    id: string; name: string; phone_e164: string | null; cust_status: string;
    cust_call_at: string | Date; cust_call_tz: string | null; claimed_by_name: string | null;
  }>(
    `WITH due AS (
       SELECT id FROM crm_leads
       WHERE cust_status IN ('mid_call', 'high_call') AND cust_call_reminded_at IS NULL
         AND cust_call_at <= now() + make_interval(mins => $1::int)
         AND cust_call_at > now() - interval '5 minutes'
       FOR UPDATE SKIP LOCKED
     )
     UPDATE crm_leads l SET cust_call_reminded_at = now()
     FROM due WHERE l.id = due.id
     RETURNING l.id, l.name, l.phone_e164, l.cust_status, l.cust_call_at, l.cust_call_tz, l.claimed_by_name`,
    [REMIND_BEFORE_MINUTES]
  );
  for (const c of due) {
    const when = new Intl.DateTimeFormat("en-US", {
      timeZone: c.cust_call_tz || "America/New_York",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(c.cust_call_at));
    const kind = c.cust_status === "high_call" ? "High-ticket" : "Mid-ticket";
    const closer = c.claimed_by_name || "Unassigned";
    await postToCustomerChannels(
      `⏰ Strategy call in ${REMIND_BEFORE_MINUTES} min`,
      [`${c.name || "A customer"} · ${kind} · ${when} · Closer: ${closer}`]
    );
    if (c.phone_e164) {
      const first = (c.name || "").trim().split(/\s+/)[0];
      await sendSms(
        c.phone_e164,
        `yo${first ? ` ${first}` : ""}, quick reminder: your strategy call${c.claimed_by_name ? ` with ${c.claimed_by_name.split(" ")[0]}` : ""} is at ${when}, about ${REMIND_BEFORE_MINUTES} min from now. talk soon`
      );
    }
    await query(
      `INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
       VALUES ($1, 'note', $2::jsonb, 'system', 'CRM')`,
      [c.id, JSON.stringify({ text: `⏰ Sent the ${REMIND_BEFORE_MINUTES}-minute strategy call reminder${c.phone_e164 ? " (text + team ping)" : " (team ping; no phone number to text)"}` })]
    ).catch(() => {});
  }
}

// Texts one number from TWILIO_PHONE_NUMBER. Best effort: a failure is logged,
// never thrown.
async function sendSms(to: string, body: string) {
  const account = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  if (!account || !token || !from) return;
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${account}:${token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: from, Body: body }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("Reminder text failed", res.status, (await res.text()).slice(0, 300));
  } catch (e) {
    console.error("Reminder text failed", e);
  }
}

// One Slack + one Discord message in the customers channel (falls back to
// the opt-in channel, like the check-in pings).
async function postToCustomerChannels(title: string, lines: string[]) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.brandacquisition.co").replace(/\/$/, "");
  const slack = process.env.CUSTOMER_SLACK_WEBHOOK_URL || process.env.SLACK_FREE_COURSE_WEBHOOK_URL;
  const discord = process.env.CUSTOMER_DISCORD_WEBHOOK_URL || process.env.DISCORD_FREE_COURSE_WEBHOOK_URL;
  await Promise.all([
    slack
      ? fetch(slack, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: `*${slackText(title)}*\n${lines.map((l) => `• ${slackText(l)}`).join("\n")}\n<${site}/crm|Open the CRM>`,
          }),
        }).catch((e) => console.error("Slack reminder failed", e))
      : null,
    discord
      ? fetch(discord, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            embeds: [{ title, description: lines.map((l) => `• ${l}`).join("\n").slice(0, 4000), color: 0x7c3aed, timestamp: new Date().toISOString() }],
            allowed_mentions: { parse: [] },
          }),
        }).catch((e) => console.error("Discord reminder failed", e))
      : null,
  ]);
}
