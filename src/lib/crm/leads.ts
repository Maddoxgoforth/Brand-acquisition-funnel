import "server-only";

import { createHmac } from "node:crypto";

import { sendMetaEvent } from "@/lib/meta";
import { sendTikTokEvent } from "@/lib/tiktok";

import { leadAnswered } from "./answered";
import { PAST_LEAD_ORDER } from "./pastLeadOrder";
import { query } from "./db";
import { moveDueCheckins, sendCallReminders } from "./customers";
import { giveDueStrikes, optInsWaiting } from "./kpis";
import { partnerMoney } from "./partnerAnalytics";
import { closerCosts } from "./pay";
import {
  ANSWERED_STATUS_IDS,
  CLOSE_PLANS,
  TIMED_STATUSES,
  isClosePlan,
  isCustomerStatus,
  type ClosePlan,
  FUNNEL_STEPS,
  OPT_IN_SOURCES,
  SOURCES,
  SOURCE_IDS,
  STAT_RANGES,
  classifyField,
  cleanPhone,
  isOptInSource,
  isStatusId,
  toE164,
  type Access,
  type Actor,
  type Lead,
  type LeadEvent,
  type LiveCall,
  type OptInChannel,
  type SourceId,
  type StatRange,
  type Stats,
  type StatusId,
  type LeaderboardRow,
  type TeamSummary,
  type CloseSplit,
  type Revenue,
} from "./constants";

export type LeadRow = {
  id: string;
  source: SourceId;
  name: string;
  phone: string;
  phone_e164: string | null;
  email: string;
  extra: Record<string, unknown> | string | null;
  status: StatusId;
  notes: string;
  appointment_at: string | Date | null;
  appointment_tz: string | null;
  recording_url: string | null;
  first_contact_at: string | Date | null;
  opt_in_count: number;
  last_opt_in_at: string | Date | null;
  attribution: Record<string, unknown> | string | null;
  call_count: number;
  last_called_at: string | Date | null;
  claimed_by_id: string | null;
  claimed_by_name: string | null;
  claimed_at: string | Date | null;
  close_plan: string | null;
  close_amount: number | null;
  closed_at: string | Date | null;
  closed_by_name: string | null;
  payment_proof_id: string | null;
  missed_call_at?: string | Date | null;
  missed_voicemail_sid?: string | null;
  live_call_by_id?: string | null;
  live_call_by_name?: string | null;
  live_call_state?: string | null;
  live_call_at?: string | Date | null;
  live_call_room?: string | null;
  blocked_at?: string | Date | null;
  blocked_by_name?: string | null;
  affiliate_name?: string | null;
  cust_status?: string | null;
  cust_next_at?: string | Date | null;
  cust_moved_at?: string | Date | null;
  cust_notes?: Record<string, string> | string | null;
  cust_call_at?: string | Date | null;
  cust_call_tz?: string | null;
  cust_close_price?: string | number | null;
  cust_ai_overview?: unknown;
  cust_noshow_from?: string | null;
  cust_cash_collected?: string | number | null;
  cust_payment_split?: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

function iso(value: string | Date | null) {
  return value === null ? null : new Date(value).toISOString();
}

// Attribution keys the CRM screens may show. Browser ids (fbc/fbp), IP and
// user agent stay on the server for the Conversions API.
const PUBLIC_ATTRIBUTION = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "landing_page",
];

function parseJson(value: Record<string, unknown> | string | null | undefined) {
  return (typeof value === "string" ? JSON.parse(value) : value ?? {}) as Record<string, unknown>;
}

export function rawAttribution(row: { attribution?: Record<string, unknown> | string | null }) {
  return cleanExtra(parseJson(row.attribution));
}

// A call nobody cleared (missed status callback) stops showing after this
// long: ringing can't last more than a couple of minutes, a real call rarely
// runs past 3 hours.
const DIALING_MAX_MS = 3 * 60_000;
const LIVE_MAX_MS = 3 * 60 * 60_000;

function liveCallOf(row: LeadRow): LiveCall | null {
  const state = row.live_call_state;
  if ((state !== "dialing" && state !== "live") || !row.live_call_at || !row.live_call_by_id) return null;
  const since = new Date(row.live_call_at);
  const age = Date.now() - since.getTime();
  if (age > (state === "live" ? LIVE_MAX_MS : DIALING_MAX_MS)) return null;
  return { byId: row.live_call_by_id, byName: row.live_call_by_name || "Someone", state, since: since.toISOString() };
}

export const leadFromRow = (row: LeadRow) => toLead(row);

function toLead(row: LeadRow): Lead {
  const rawExtra =
    typeof row.extra === "string" ? JSON.parse(row.extra) : row.extra ?? {};
  return {
    id: row.id,
    source: row.source,
    name: row.name,
    phone: row.phone,
    phoneE164: row.phone_e164,
    email: row.email,
    extra: cleanExtra(rawExtra),
    status: row.status,
    notes: row.notes,
    appointmentAt: iso(row.appointment_at ?? null),
    appointmentTz: row.appointment_tz ?? null,
    recordingUrl: row.recording_url ?? null,
    firstContactAt: iso(row.first_contact_at ?? null),
    optInCount: Number(row.opt_in_count ?? 1),
    lastOptInAt: iso(row.last_opt_in_at ?? null) ?? iso(row.created_at)!,
    attribution: Object.fromEntries(
      Object.entries(rawAttribution(row)).filter(([k]) => PUBLIC_ATTRIBUTION.includes(k))
    ),
    callCount: Number(row.call_count),
    lastCalledAt: iso(row.last_called_at),
    claimedById: row.claimed_by_id ?? null,
    claimedByName: row.claimed_by_name ?? null,
    claimedAt: iso(row.claimed_at ?? null),
    closePlan: isClosePlan(row.close_plan) ? row.close_plan : null,
    closeAmount: row.close_amount ?? null,
    closedAt: iso(row.closed_at ?? null),
    closedByName: row.closed_by_name ?? null,
    hasPaymentProof: Boolean(row.payment_proof_id),
    missedCallAt: iso(row.missed_call_at ?? null),
    hasVoicemail: Boolean(row.missed_voicemail_sid),
    liveCall: liveCallOf(row),
    blockedAt: iso(row.blocked_at ?? null),
    blockedByName: row.blocked_by_name ?? null,
    affiliateName: row.affiliate_name ?? null,
    customerStatus: isCustomerStatus(row.cust_status) ? row.cust_status : null,
    customerNextAt: iso(row.cust_next_at ?? null),
    customerMovedAt: iso(row.cust_moved_at ?? null),
    customerCallAt: iso(row.cust_call_at ?? null),
    customerCallTz: row.cust_call_tz ?? null,
    customerNoShowFrom:
      row.cust_noshow_from === "mid_call" || row.cust_noshow_from === "high_call" ? row.cust_noshow_from : null,
    customerAiOverview:
      row.cust_ai_overview == null
        ? null
        : ((typeof row.cust_ai_overview === "string" ? JSON.parse(row.cust_ai_overview) : row.cust_ai_overview) as Lead["customerAiOverview"]),
    customerClosePrice: row.cust_close_price == null ? null : Number(row.cust_close_price),
    customerCashCollected: row.cust_cash_collected == null ? null : Number(row.cust_cash_collected),
    customerPaymentSplit: row.cust_payment_split ?? null,
    customerNotes:
      (typeof row.cust_notes === "string" ? JSON.parse(row.cust_notes) : row.cust_notes) ?? {},
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
  };
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

// Extra fields are stored as flat label → text so the UI can always show and
// edit them, whatever shape they arrived in.
function cleanExtra(input: unknown): Record<string, string> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    const label = key.trim().slice(0, 80);
    const text = stringify(value).slice(0, 5000);
    if (label && text) out[label] = text;
  }
  return out;
}

export type LeadInput = {
  name: string;
  phone: string;
  email: string;
  extra: Record<string, string>;
  attribution?: Record<string, string>;
};

// Accepts any object (a form post, a CSV row, a webhook payload). Pulls out
// name / phone / email by common header names and keeps every other field
// under `extra`, so nothing that gets sent in is dropped.
export function normalizeLeadInput(raw: unknown): LeadInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const rest: Record<string, unknown> = {};
  let name = "";
  let first = "";
  let last = "";
  let phone = "";
  let email = "";

  for (const [key, value] of Object.entries(raw)) {
    if (key.trim().toLowerCase() === "extra" && value && typeof value === "object") {
      Object.assign(rest, value);
      continue;
    }
    // The first non-empty match wins; later matches stay as extra info.
    const text = stringify(value);
    const field = text ? classifyField(key) : null;
    if (field === "name" && !name) name = text;
    else if (field === "first" && !first) first = text;
    else if (field === "last" && !last) last = text;
    else if (field === "phone" && !phone) phone = cleanPhone(text);
    else if (field === "email" && !email) email = text;
    else rest[key] = value;
  }

  if (!name) name = [first, last].filter(Boolean).join(" ");
  if (!name && !phone && !email) return null;

  return {
    name: name.slice(0, 200),
    phone: phone.slice(0, 40),
    email: email.slice(0, 200).toLowerCase(),
    extra: cleanExtra(rest),
  };
}

// A claimed lead that has sat in a No answer column for 8 hours goes back to
// unclaimed so anyone can call it. The clock is the latest of: when it moved
// into its column, its last call, and when it was (re)claimed. Runs at most
// once a minute per server, from the board's list refresh.
const NO_ANSWER_RELEASE_HOURS = 8;
let lastNoAnswerSweep = 0;

export async function releaseStaleNoAnswerClaims(): Promise<number> {
  if (Date.now() - lastNoAnswerSweep < 60_000) return 0;
  lastNoAnswerSweep = Date.now();
  const rows = await query<{ id: string }>(
    `WITH stale AS (
       SELECT l.id, l.claimed_by_name FROM crm_leads l
       WHERE l.status IN ('no_answer', 'no_answer_2', 'no_answer_3')
         AND l.claimed_by_id IS NOT NULL
         AND greatest(
               coalesce((SELECT max(e.created_at) FROM crm_events e
                         WHERE e.lead_id = l.id AND e.type = 'status'), l.created_at),
               coalesce(l.last_called_at, 'epoch'),
               coalesce(l.claimed_at, 'epoch')
             ) < now() - $1::int * interval '1 hour'
     ), released AS (
       UPDATE crm_leads l
       SET claimed_by_id = NULL, claimed_by_name = NULL, claimed_at = NULL, updated_at = now()
       FROM stale s WHERE l.id = s.id AND l.claimed_by_id IS NOT NULL
       RETURNING l.id, s.claimed_by_name
     )
     INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
     SELECT id, 'claim',
            jsonb_build_object('action', 'released', 'by', 'CRM', 'reason', 'no_answer_8h',
                               'from', coalesce(claimed_by_name, '')),
            'system', 'CRM'
     FROM released RETURNING lead_id AS id`,
    [NO_ANSWER_RELEASE_HOURS]
  );
  return rows.length;
}

export async function listLeads(source: SourceId): Promise<Lead[]> {
  await releaseStaleNoAnswerClaims().catch((e) => console.error("no-answer release failed", e));
  await giveDueStrikes().catch((e) => console.error("KPI strikes failed", e));
  await moveDueCheckins().catch((e) => console.error("Customer check-ins failed", e));
  await sendCallReminders().catch((e) => console.error("Call reminders failed", e));
  // New applications show newest first (call them while they're warm). The
  // past leads show 18+ / has-a-job applicants first (pastLeadOrder.ts), then
  // the rest in the order they were added.
  const order =
    isOptInSource(source)
      ? "coalesce(last_opt_in_at, created_at) DESC, seq DESC"
      : PAST_LEAD_ORDER;
  const rows = await query<LeadRow>(
    `SELECT * FROM crm_leads WHERE source = $1 ORDER BY ${order}`,
    [source]
  );
  return rows.map(toLead);
}

// Free-course opt-ins that arrived after `since` (a cursor from an earlier
// call). The cursor is the database's own clock, so the page and the server
// never disagree about what counts as new.
export async function listNewApplications(
  since: string | null
): Promise<{ cursor: string; leads: Lead[] }> {
  const [{ now }] = await query<{ now: string | Date }>(`SELECT now() AS now`);
  const cursor = iso(now)!;
  if (!since) return { cursor, leads: [] };

  const rows = await query<LeadRow>(
    `SELECT * FROM crm_leads
     WHERE source = ANY($3::text[])
       AND coalesce(last_opt_in_at, created_at) > $1::timestamptz
       AND coalesce(last_opt_in_at, created_at) <= $2::timestamptz
     ORDER BY coalesce(last_opt_in_at, created_at) DESC, seq DESC LIMIT 50`,
    [since, cursor, OPT_IN_SOURCES]
  );
  return { cursor, leads: rows.map(toLead) };
}

// The full row (with browser ids / IP) for sending conversions to Meta.
export async function getLeadForTracking(id: string) {
  const rows = await query<LeadRow>(`SELECT * FROM crm_leads WHERE id = $1`, [id]);
  return rows[0] ? { lead: toLead(rows[0]), attribution: rawAttribution(rows[0]) } : null;
}

export async function getLead(id: string): Promise<Lead | null> {
  const rows = await query<LeadRow>(`SELECT * FROM crm_leads WHERE id = $1`, [
    id,
  ]);
  return rows[0] ? toLead(rows[0]) : null;
}

export async function listEvents(leadId: string): Promise<LeadEvent[]> {
  const rows = await query<{
    id: number | string;
    type: LeadEvent["type"];
    data: Record<string, string> | string;
    actor_name: string | null;
    created_at: string | Date;
  }>(
    `SELECT id, type, data, actor_name, created_at FROM crm_events
     WHERE lead_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
    [leadId]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    type: row.type,
    data: typeof row.data === "string" ? JSON.parse(row.data) : row.data,
    actorName: row.actor_name,
    createdAt: iso(row.created_at)!,
  }));
}

async function addEvent(
  leadId: string,
  type: LeadEvent["type"],
  data: Record<string, string> = {},
  actor: Actor | null = null
) {
  await query(
    `INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
     VALUES ($1, $2, $3::jsonb, $4, $5)`,
    [leadId, type, JSON.stringify(data), actor?.id ?? null, actor?.name ?? null]
  );
}

// Inserts leads into one list, skipping any whose phone or email is already
// in that list (or repeated inside the same batch). Returns how many were
// added vs skipped.
export async function addLeads(
  source: SourceId,
  inputs: LeadInput[],
  via: string,
  actor: Actor | null = null
): Promise<{ added: number; skipped: number; leads: Lead[] }> {
  const seenPhones = new Set<string>();
  const seenEmails = new Set<string>();
  const batch: (LeadInput & { phone_e164: string | null; attribution: Record<string, string> })[] = [];

  for (const raw of inputs) {
    const input = {
      ...raw,
      phone: cleanPhone(raw.phone),
      email: raw.email.trim().toLowerCase(),
    };
    const phone_e164 = toE164(input.phone);
    if (phone_e164 && seenPhones.has(phone_e164)) continue;
    if (!phone_e164 && input.email && seenEmails.has(input.email)) continue;
    if (phone_e164) seenPhones.add(phone_e164);
    if (input.email) seenEmails.add(input.email);
    batch.push({ ...input, phone_e164, attribution: cleanExtra(input.attribution ?? {}) });
  }

  const inserted: Lead[] = [];
  const CHUNK = 400;
  for (let i = 0; i < batch.length; i += CHUNK) {
    const rows = await query<LeadRow>(
      `INSERT INTO crm_leads (source, name, phone, phone_e164, email, extra, attribution)
       SELECT $1, x.name, x.phone, x.phone_e164, x.email, x.extra, x.attribution
       FROM (
         SELECT el->>'name' AS name, el->>'phone' AS phone,
                el->>'phone_e164' AS phone_e164, el->>'email' AS email,
                el->'extra' AS extra, coalesce(el->'attribution', '{}'::jsonb) AS attribution, ord
         FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS a(el, ord)
       ) AS x
       WHERE NOT EXISTS (
         SELECT 1 FROM crm_leads l
         WHERE l.source = $1 AND (
           (x.phone_e164 IS NOT NULL AND l.phone_e164 = x.phone_e164)
           OR (x.phone_e164 IS NULL AND x.email <> '' AND l.email = x.email)
         )
       )
       ORDER BY x.ord
       RETURNING *`,
      [source, JSON.stringify(batch.slice(i, i + CHUNK))]
    );
    inserted.push(...rows.map(toLead));
  }

  if (inserted.length > 0) {
    await query(
      `INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
       SELECT id::uuid, 'created', $2::jsonb, $3, $4
       FROM jsonb_array_elements_text($1::jsonb) AS id`,
      [
        JSON.stringify(inserted.map((l) => l.id)),
        JSON.stringify({ via }),
        actor?.id ?? via,
        actor?.name ?? null,
      ]
    );
  }

  // Someone already in Free course applications opted in again: put them
  // back in To dial (a fresh lead to call) and note it. Leads in Closed or
  // Do not call stay where they are but still get the note and count.
  const reOptedIn: Lead[] = [];
  if (isOptInSource(source)) {
    const insertedKeys = new Set(
      inserted.flatMap((l) => [l.phoneE164, l.email].filter(Boolean))
    );
    for (const input of batch) {
      if (
        (input.phone_e164 && insertedKeys.has(input.phone_e164)) ||
        (!input.phone_e164 && input.email && insertedKeys.has(input.email))
      ) {
        continue;
      }
      const lead = await reOptIn(source, input, via, actor);
      if (lead) reOptedIn.push(lead);
    }
  }

  return {
    added: inserted.length,
    skipped: inputs.length - inserted.length - reOptedIn.length,
    leads: [...inserted, ...reOptedIn],
  };
}

async function reOptIn(
  source: SourceId,
  input: LeadInput & { phone_e164: string | null; attribution: Record<string, string> },
  via: string,
  actor: Actor | null
): Promise<Lead | null> {
  const [existing] = await query<LeadRow>(
    `SELECT * FROM crm_leads
     WHERE source = $3 AND (
       ($1::text IS NOT NULL AND phone_e164 = $1)
       OR ($1::text IS NULL AND $2 <> '' AND email = $2)
     )
     ORDER BY created_at LIMIT 1`,
    [input.phone_e164, input.email, source]
  );
  if (!existing) return null;
  const keep = existing.status === "closed" || existing.status === "do_not_call";
  const [row] = await query<LeadRow>(
    `UPDATE crm_leads SET
       opt_in_count = opt_in_count + 1,
       last_opt_in_at = now(),
       status = CASE WHEN $2 THEN status ELSE 'new' END,
       appointment_at = CASE WHEN $2 THEN appointment_at ELSE NULL END,
       appointment_tz = CASE WHEN $2 THEN appointment_tz ELSE NULL END,
       -- Every opt-in restarts the speed-to-lead timer, whatever column the
       -- lead is in (owner, Nov 16 2026). Closed / Do not call keep their column.
       first_contact_at = NULL,
       email = CASE WHEN email = '' THEN $3 ELSE email END,
       attribution = CASE WHEN $4::jsonb = '{}'::jsonb THEN attribution ELSE $4::jsonb END,
       extra = extra || $5::jsonb,
       updated_at = now()
     WHERE id = $1 RETURNING *`,
    [existing.id, keep, input.email, JSON.stringify(input.attribution), JSON.stringify(input.extra)]
  );
  await addEvent(
    existing.id,
    "reoptin",
    {
      via,
      from: existing.status,
      name: input.name,
      email: input.email,
      phone: input.phone,
      count: String(row.opt_in_count),
    },
    actor
  );
  return toLead(row);
}

// One-off clean-up for leads imported before a column was recognized: their
// phone / email / name ended up under `extra`. Moves those values into the
// real fields. Safe to run repeatedly; returns how many leads it fixed.
export async function repairContactFields(): Promise<number> {
  const rows = await query<LeadRow>(
    `SELECT * FROM crm_leads
     WHERE (phone = '' OR email = '' OR name = '') AND extra <> '{}'::jsonb`
  );

  const fixes: Record<string, unknown>[] = [];
  for (const lead of rows.map(toLead)) {
    const found = normalizeLeadInput(lead.extra);
    if (!found) continue;
    const name = lead.name || found.name;
    const phone = lead.phone || found.phone;
    const email = lead.email || found.email;
    if (name === lead.name && phone === lead.phone && email === lead.email) {
      continue;
    }
    // Keep any extra field that wasn't the one promoted.
    const extra = { ...lead.extra };
    for (const key of Object.keys(extra)) {
      const field = classifyField(key);
      const used =
        (field === "phone" && !lead.phone && cleanPhone(extra[key]) === phone) ||
        (field === "email" && !lead.email && extra[key].toLowerCase() === email) ||
        ((field === "name" || field === "first" || field === "last") &&
          !lead.name);
      if (used) delete extra[key];
    }
    fixes.push({ id: lead.id, name, phone, phone_e164: toE164(phone), email, extra });
  }

  const CHUNK = 400;
  for (let i = 0; i < fixes.length; i += CHUNK) {
    await query(
      `UPDATE crm_leads l
       SET name = x.name, phone = x.phone, phone_e164 = x.phone_e164,
           email = x.email, extra = x.extra
       FROM jsonb_to_recordset($1::jsonb)
         AS x(id uuid, name text, phone text, phone_e164 text, email text, extra jsonb)
       WHERE l.id = x.id`,
      [JSON.stringify(fixes.slice(i, i + CHUNK))]
    );
  }
  return fixes.length;
}

export type LeadPatch = {
  name?: string;
  phone?: string;
  email?: string;
  notes?: string;
  status?: StatusId;
  extra?: Record<string, string>;
  // "" clears it.
  recordingUrl?: string;
  // Sets (or with null, clears) the time of a lead in "Appointment
  // scheduled". A lead can sit in that column with no time set.
  appointment?: { at: string; timeZone: string } | null;
};

export async function updateLead(
  id: string,
  patch: LeadPatch,
  actor: Actor | null = null
): Promise<Lead | null> {
  const current = await getLead(id);
  if (!current) return null;

  const next = {
    name: patch.name?.slice(0, 200) ?? current.name,
    phone: patch.phone !== undefined ? cleanPhone(patch.phone).slice(0, 40) : current.phone,
    email: patch.email?.slice(0, 200).toLowerCase() ?? current.email,
    notes: patch.notes?.slice(0, 20000) ?? current.notes,
    status:
      patch.status && isStatusId(patch.status) ? patch.status : current.status,
    extra: patch.extra ? cleanExtra(patch.extra) : current.extra,
  };

  // Closing needs a plan and a payment screenshot, so it only happens
  // through closeLead.
  if (next.status === "closed" && current.status !== "closed") {
    throw new CloseNeedsDetailsError();
  }

  // The time (booked call or callback) only exists while the lead sits in
  // one of those columns, and is optional there. A new column starts with
  // no time unless one is given.
  let appointmentAt = current.appointmentAt;
  let appointmentTz = current.appointmentTz;
  if (TIMED_STATUSES.includes(next.status)) {
    if (patch.appointment !== undefined) {
      appointmentAt = patch.appointment?.at ?? null;
      appointmentTz = patch.appointment?.timeZone ?? null;
    } else if (next.status !== current.status) {
      appointmentAt = null;
      appointmentTz = null;
    }
  } else {
    appointmentAt = null;
    appointmentTz = null;
  }
  const leavingClosed = current.status === "closed" && next.status !== "closed";

  const rows = await query<LeadRow>(
    `UPDATE crm_leads
     SET name = $2, phone = $3, phone_e164 = $4, email = $5, notes = $6,
         status = $7, extra = $8::jsonb, appointment_at = $9,
         appointment_tz = $10, recording_url = $11, updated_at = now(),
         close_plan = CASE WHEN $12 THEN NULL ELSE close_plan END,
         close_amount = CASE WHEN $12 THEN NULL ELSE close_amount END,
         closed_at = CASE WHEN $12 THEN NULL ELSE closed_at END,
         closed_by_id = CASE WHEN $12 THEN NULL ELSE closed_by_id END,
         closed_by_name = CASE WHEN $12 THEN NULL ELSE closed_by_name END,
         cust_next_at = CASE WHEN $12 AND cust_status = 'base44' THEN NULL ELSE cust_next_at END,
         cust_moved_at = CASE WHEN $12 AND cust_status = 'base44' THEN NULL ELSE cust_moved_at END,
         cust_status = CASE WHEN $12 AND cust_status = 'base44' THEN NULL ELSE cust_status END
     WHERE id = $1 RETURNING *`,
    [
      id,
      next.name,
      next.phone,
      toE164(next.phone),
      next.email,
      next.notes,
      next.status,
      JSON.stringify(next.extra),
      appointmentAt,
      appointmentTz,
      patch.recordingUrl !== undefined
        ? patch.recordingUrl.trim() || null
        : current.recordingUrl,
      leavingClosed,
    ]
  );

  if (next.status !== current.status && !current.firstContactAt) {
    await markFirstContact(id);
  }
  if (next.status !== current.status) {
    await addEvent(id, "status", { from: current.status, to: next.status }, actor);
  }
  if (next.status !== current.status) {
    await reportStageToAdPlatforms(id, next.status);
  }
  if (TIMED_STATUSES.includes(next.status) && appointmentAt !== current.appointmentAt) {
    await addEvent(id, "appointment", {
      at: appointmentAt ?? "",
      timeZone: appointmentTz ?? "",
      kind: next.status,
    }, actor);
  }
  return rows[0] ? toLead(rows[0]) : null;
}

export class CloseNeedsDetailsError extends Error {
  constructor() {
    super("Closing a lead needs the plan and a screenshot of the payment.");
  }
}

// Moves a lead to Closed with its plan and payment screenshot (a resized
// JPEG/PNG/WebP, base64), credits the close, and posts it to Discord.
export async function closeLead(
  id: string,
  plan: ClosePlan,
  proof: { mime: string; base64: string },
  actor: Actor
): Promise<{ lead: Lead; discordProblem: string | null } | null> {
  const current = await getLead(id);
  if (!current) return null;
  const amount = CLOSE_PLANS.find((p) => p.id === plan)!.amount;

  const [saved] = await query<{ id: string }>(
    `INSERT INTO crm_payment_proofs (lead_id, mime, data)
     VALUES ($1, $2, decode($3, 'base64')) RETURNING id`,
    [id, proof.mime, proof.base64]
  );
  const rows = await query<LeadRow>(
    `UPDATE crm_leads
     SET status = 'closed', close_plan = $2, close_amount = $3, closed_at = now(),
         closed_by_id = $4, closed_by_name = $5, payment_proof_id = $6,
         appointment_at = NULL, appointment_tz = NULL, updated_at = now(),
         -- The closer owns the customer from here on (Customers board
         -- upsells included; owner, Nov 24 2026).
         claimed_by_id = $4,
         claimed_by_name = $5,
         claimed_at = CASE WHEN claimed_by_id = $4 THEN coalesce(claimed_at, now()) ELSE now() END,
         cust_next_at = CASE WHEN cust_status IS NULL THEN now() + interval '7 days' ELSE cust_next_at END,
         cust_moved_at = CASE WHEN cust_status IS NULL THEN now() ELSE cust_moved_at END,
         cust_status = coalesce(cust_status, 'base44')
     WHERE id = $1 RETURNING *`,
    [id, plan, amount, actor.id, actor.name, saved.id]
  );
  if (!current.firstContactAt) await markFirstContact(id);
  if (current.status !== "closed") {
    await addEvent(id, "status", { from: current.status, to: "closed", plan }, actor);
    await reportStageToAdPlatforms(id, "closed");
  } else {
    await addEvent(id, "close", { plan }, actor);
  }
  const lead = rows[0] ? toLead(rows[0]) : null;
  const discordProblem = lead ? await announceClose(lead, saved.id, actor) : null;
  return lead ? { lead, discordProblem } : null;
}

// A link Discord can load the payment screenshot from without signing in.
// The signature makes it unguessable.
export function paymentProofUrl(proofId: string) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.brandacquisition.co").replace(/\/$/, "");
  return `${site}/api/payment-proof/${proofId}?sig=${signProof(proofId)}`;
}

export function signProof(proofId: string) {
  return createHmac("sha256", process.env.CRM_SESSION_SECRET || "dev-secret")
    .update(`payment-proof:${proofId}`)
    .digest("hex")
    .slice(0, 32);
}

export async function getPaymentProof(proofId: string) {
  const rows = await query<{ mime: string; data: string }>(
    `SELECT mime, encode(data, 'base64') AS data FROM crm_payment_proofs WHERE id = $1`,
    [proofId]
  );
  return rows[0] ? { mime: rows[0].mime, bytes: Buffer.from(rows[0].data, "base64") } : null;
}

export async function getLeadProofId(leadId: string) {
  const rows = await query<{ payment_proof_id: string | null }>(
    `SELECT payment_proof_id FROM crm_leads WHERE id = $1`,
    [leadId]
  );
  return rows[0]?.payment_proof_id ?? null;
}

// The Zapier workflow "CRM close → #successful-payments" (catch hook).
// ZAPIER_CLOSE_WEBHOOK_URL overrides it.
const DEFAULT_CLOSE_WEBHOOK = "https://hooks.zapier.com/hooks/catch/18009751/Y15K2rmN1M2uVVHA/";

// Sends the close to the Zapier workflow that posts it in Discord's
// #successful-payments. Never blocks the close; returns a problem to show
// in the CRM if the post didn't go out.
async function announceClose(lead: Lead, proofId: string, actor: Actor): Promise<string | null> {
  const hook = process.env.ZAPIER_CLOSE_WEBHOOK_URL || DEFAULT_CLOSE_WEBHOOK;
  try {
    const res = await fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: lead.name,
        phone: lead.phone,
        email: lead.email,
        plan: lead.closePlan,
        plan_label: CLOSE_PLANS.find((p) => p.id === lead.closePlan)?.label ?? "",
        amount: lead.closeAmount,
        closed_by: actor.name,
        source: SOURCES.find((s) => s.id === lead.source)?.label ?? lead.source,
        screenshot_url: paymentProofUrl(proofId),
        lead_id: lead.id,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error(`Close webhook failed: ${res.status}`);
      return `Saved, but the Discord post failed (Zapier answered ${res.status}).`;
    }
    return null;
  } catch (error) {
    console.error("Close webhook request failed:", error);
    return "Saved, but the Discord post couldn't be sent (Zapier didn't answer).";
  }
}

// Tells Meta and TikTok when an opt-in closes (signs up for Base44 through
// the affiliate link on the call), so ads can learn from buyers. Appointment
// scheduled is only a callback for leads who couldn't set up right then, so it
// is never sent as a conversion. The event id is fixed per lead and stage, so
// moving a card back and forth never counts twice.
const META_STAGES: Partial<Record<StatusId, string>> = {
  closed: "Purchase",
};

async function reportStageToAdPlatforms(id: string, status: StatusId) {
  const name = META_STAGES[status];
  if (!name) return;
  try {
    const found = await getLeadForTracking(id);
    if (!found || !isOptInSource(found.lead.source)) return;
    const { lead, attribution } = found;
    const value = lead.closeAmount ?? Number(process.env.META_PURCHASE_VALUE || 250);
    await sendMetaEvent({
      name,
      eventId: `${lead.id}-${status}`,
      url: attribution.landing_url || undefined,
      user: {
        email: lead.email,
        phone: lead.phoneE164 ?? lead.phone,
        firstName: lead.name,
        ip: attribution.ip,
        userAgent: attribution.user_agent,
        fbc: attribution.fbc,
        fbp: attribution.fbp,
        externalId: lead.id,
      },
      customData:
        name === "Purchase" ? { currency: "USD", value } : { lead_source: lead.source },
    });
    await sendTikTokEvent({
      name,
      eventId: `${lead.id}-${status}`,
      url: attribution.landing_url || undefined,
      user: {
        email: lead.email,
        phone: lead.phoneE164 ?? lead.phone,
        ip: attribution.ip,
        userAgent: attribution.user_agent,
        ttp: attribution.ttp,
        ttclid: attribution.ttclid,
        externalId: lead.id,
      },
      properties:
        name === "Purchase"
          ? { currency: "USD", value, content_name: "mentorship" }
          : { content_name: "call_booked" },
    });
  } catch (error) {
    console.error("Reporting stage to Meta failed:", error);
  }
}

export async function deleteLead(id: string): Promise<boolean> {
  const rows = await query(`DELETE FROM crm_leads WHERE id = $1 RETURNING id`, [
    id,
  ]);
  return rows.length > 0;
}

async function markFirstContact(id: string) {
  await query(
    `UPDATE crm_leads SET first_contact_at = now()
     WHERE id = $1 AND first_contact_at IS NULL`,
    [id]
  );
}

// A Twilio moment of a dialer call (ringing, answered, ended), saved on its
// "call" event. The first one of each kind is kept. Used by the KPI rules.
export async function markCallMoment(callSid: string, key: "ringAt" | "answeredAt" | "endAt", at: string) {
  await query(
    `UPDATE crm_events SET data = jsonb_build_object($2::text, $3::text) || data
     WHERE type = 'call' AND data->>'callSid' = $1`,
    [callSid, key, at]
  );
}

export async function recordCall(id: string, callSid: string, actor: Actor | null, waitingCheck = false) {
  // Past leads don't count for the dial KPI while new opt-ins are waiting.
  // Never let this check get in the way of the call itself.
  const waiting =
    waitingCheck && actor
      ? await optInsWaiting(actor.id).catch((e) => {
          console.error("KPI opt-in check failed", e);
          return 0;
        })
      : 0;
  await markFirstContact(id);
  await query(
    `UPDATE crm_leads
     SET call_count = call_count + 1, last_called_at = now(), updated_at = now(),
         missed_call_at = NULL, missed_call_sid = NULL, missed_voicemail_sid = NULL,
         live_call_sid = $2, live_call_by_id = $3, live_call_by_name = $4,
         live_call_state = 'dialing', live_call_at = now()
     WHERE id = $1`,
    [id, callSid || null, actor?.id ?? "unknown", actor?.name ?? "Someone"]
  );
  await addEvent(id, "call", { callSid, ...(waiting > 0 ? { optInsWaiting: String(waiting) } : {}) }, actor);
  // The first person to call a lead claims it.
  if (actor) {
    const claimed = await query(
      `UPDATE crm_leads
       SET claimed_by_id = $2, claimed_by_name = $3, claimed_at = now()
       WHERE id = $1 AND claimed_by_id IS NULL RETURNING id`,
      [id, actor.id, actor.name]
    );
    if (claimed.length) await addEvent(id, "claim", { action: "claimed", by: actor.name }, actor);
  }
}

export class ClaimConflictError extends Error {}

// Claim (or release) a lead. Anyone can claim a lead nobody has; a lead
// someone else claimed can only be taken over or released by the owner.
export async function setClaim(
  id: string,
  claim: boolean,
  actor: Actor,
  isOwner: boolean
): Promise<Lead | null> {
  const current = await getLead(id);
  if (!current) return null;
  const mine = current.claimedById === actor.id;
  if (claim && mine) return current;
  if (!claim && !current.claimedById) return current;
  if (current.claimedById && !mine && !isOwner) {
    throw new ClaimConflictError(
      `${current.claimedByName || "Someone else"} already claimed this lead.`
    );
  }
  const rows = await query<LeadRow>(
    `UPDATE crm_leads
     SET claimed_by_id = $2, claimed_by_name = $3, claimed_at = $4, updated_at = now()
     WHERE id = $1 RETURNING *`,
    claim
      ? [id, actor.id, actor.name, new Date().toISOString()]
      : [id, null, null, null]
  );
  const action = claim ? (current.claimedById ? "took over" : "claimed") : "released";
  await addEvent(
    id,
    "claim",
    { action, by: actor.name, ...(current.claimedByName ? { from: current.claimedByName } : {}) },
    actor
  );
  return rows[0] ? toLead(rows[0]) : null;
}

export async function setCallNotes(leadId: string, eventId: number, notes: string) {
  const rows = await query(
    `UPDATE crm_events SET data = data || jsonb_build_object('notes', $3::text)
     WHERE id = $2 AND lead_id = $1 AND type = 'call' RETURNING id`,
    [leadId, eventId, notes.slice(0, 5000)]
  );
  return rows.length > 0;
}

function funnel(dialed: number, answered: number, closed: number, base: number) {
  return {
    dialed,
    answered,
    closed,
    answerRate: dialed > 0 ? answered / dialed : null,
    conversionRate: base > 0 ? closed / base : null,
  };
}

// Dashboard numbers for one time frame, only for the lists this person can
// see.
//
// Opt-ins are a cohort: the free-course leads that came in during the range,
// and what has happened to them since. Conversion = closed / opt-ins.
//
// Dial lists are activity: leads dialed (called or moved columns) during the
// range. Answered = of those, now in an answered column. Closed = moved to
// Closed during the range. Conversion = closed / dialed.
// Page tracking: one row per visitor per step, at most once per hour so
// refreshes don't pile up rows.
export const OPT_INS_PER_IP_PER_HOUR = 3;

// Records an opt-in attempt from this IP and says whether it may go through:
// only the first 3 accepted opt-ins per IP in the last hour do. Blocked
// attempts are kept (allowed = false) but don't count toward the limit, so a
// real person behind a shared IP gets back in an hour after their 3rd.
export async function allowOptInFromIp(ip: string): Promise<boolean> {
  if (!ip) return true;
  const [row] = await query<{ allowed: boolean }>(
    `WITH prior AS (
       SELECT count(*)::int AS n FROM crm_optin_ips
       WHERE ip = $1 AND allowed AND created_at > now() - interval '1 hour'
     )
     INSERT INTO crm_optin_ips (ip, allowed)
     SELECT $1, n < $2 FROM prior RETURNING allowed`,
    [ip.slice(0, 100), OPT_INS_PER_IP_PER_HOUR]
  );
  if (Math.random() < 0.05) {
    await query(`DELETE FROM crm_optin_ips WHERE created_at < now() - interval '1 day'`).catch(() => {});
  }
  return row?.allowed ?? true;
}

export async function recordSiteEvent(
  visitorId: string,
  funnelId: string,
  step: string,
  campaign: string
) {
  await query(
    `INSERT INTO site_events (visitor_id, funnel, step, campaign)
     SELECT $1, $2, $3, $4
     WHERE NOT EXISTS (
       SELECT 1 FROM site_events
       WHERE visitor_id = $1 AND funnel = $2 AND step = $3
         AND created_at > now() - interval '1 hour'
     )`,
    [visitorId.slice(0, 64), funnelId, step, campaign.slice(0, 200)]
  );
}

export async function getStats(
  access: Access,
  range: StatRange,
  owner: boolean,
  // Custom time frame (range "custom"): ISO start and end, either may be open.
  custom: { from: string | null; to: string | null } = { from: null, to: null }
): Promise<Stats> {
  const days = STAT_RANGES.find((r) => r.id === range)!.days;
  const [{ since }] = await query<{ since: string | Date | null }>(
    days === null
      ? `SELECT NULL::timestamptz AS since`
      : `SELECT now() - make_interval(days => $1) AS since`,
    days === null ? [] : [days]
  );
  const sinceIso = range === "custom" ? custom.from : since === null ? null : new Date(since).toISOString();
  const untilIso = range === "custom" ? custom.to : null;
  // End of a custom time frame. untilIso comes from Date#toISOString (see
  // parseWindow), so it is safe to put in the SQL text.
  const upTo = (expr: string) => (untilIso ? ` AND ${expr} < '${untilIso}'::timestamptz` : "");
  const answeredIds = ANSWERED_STATUS_IDS as unknown as string[];

  let optIns: Stats["optIns"] = null;
  let adFunnel: Stats["adFunnel"] = null;
  let campaigns: Stats["campaigns"] = null;
  if (access.applications) {
    const rows = await query<{
      source: SourceId;
      total: number;
      dialed: number;
      answered: number;
      booked: number;
      closed: number;
      contacted: number;
      within5: number;
      avg_s: number | null;
      median_s: number | null;
    }>(
      `SELECT source, count(*)::int AS total,
         count(*) FILTER (WHERE status <> 'new' OR call_count > 0)::int AS dialed,
         count(*) FILTER (WHERE ${leadAnswered("l", "$2")})::int AS answered,
         count(*) FILTER (WHERE status IN ('appointment', 'closed')
           OR EXISTS (SELECT 1 FROM crm_events e WHERE e.lead_id = l.id AND e.type = 'appointment'))::int AS booked,
         count(*) FILTER (WHERE status = 'closed')::int AS closed,
         count(first_contact_at)::int AS contacted,
         count(*) FILTER (WHERE first_contact_at - opt_at <= interval '5 minutes')::int AS within5,
         -- Leads called before their latest opt-in (kept in Closed / Do not
         -- call) have no speed to lead for it.
         avg(extract(epoch FROM first_contact_at - opt_at)) FILTER (WHERE first_contact_at >= opt_at)::float AS avg_s,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_contact_at - opt_at))
           FILTER (WHERE first_contact_at >= opt_at)::float AS median_s
       FROM (SELECT *, coalesce(last_opt_in_at, created_at) AS opt_at FROM crm_leads) l
       WHERE source = ANY($3::text[])
         AND ($1::timestamptz IS NULL OR opt_at >= $1::timestamptz)${upTo("opt_at")}
       GROUP BY source`,
      [sinceIso, answeredIds, OPT_IN_SOURCES]
    );

    // Unique visitors per funnel step from the page tracking.
    const steps = await query<{ funnel: string; step: string; visitors: number }>(
      `SELECT funnel, step, count(DISTINCT visitor_id)::int AS visitors
       FROM site_events
       WHERE ($1::timestamptz IS NULL OR created_at >= $1::timestamptz)${upTo("created_at")}
       GROUP BY funnel, step`,
      [sinceIso]
    );
    const visitorsAt = (funnel: string, step: string) =>
      steps.find((r) => r.funnel === funnel && r.step === step)?.visitors ?? 0;
    const tracked = steps.length > 0;

    // Opt-in rate uses tracked opt-ins over tracked visitors, so leads from
    // before page tracking existed don't inflate it.
    const rate = (f: "ads" | "organic") => {
      const views = visitorsAt(f, "view");
      return tracked && views > 0 ? visitorsAt(f, "optin") / views : null;
    };
    const channel = (source: SourceId, visitors: number | null, optInRate: number | null): OptInChannel => {
      const r = rows.find((x) => x.source === source);
      const total = r?.total ?? 0;
      const booked = r?.booked ?? 0;
      return {
        source,
        label: SOURCES.find((x) => x.id === source)!.label,
        total,
        visitors,
        optInRate,
        booked,
        bookRate: total > 0 ? booked / total : null,
        ...funnel(r?.dialed ?? 0, r?.answered ?? 0, r?.closed ?? 0, total),
        contacted: r?.contacted ?? 0,
        within5: r?.within5 ?? 0,
        waiting: total - (r?.contacted ?? 0),
        avgFirstContactSeconds: r?.avg_s ?? null,
        medianFirstContactSeconds: r?.median_s ?? null,
      };
    };
    const channels = [
      channel("ad_free_course_application", tracked ? visitorsAt("ads", "view") : null, rate("ads")),
      channel("free_course_application", tracked ? visitorsAt("organic", "view") : null, rate("organic")),
    ];
    // Both channels combined; averages weighted by how many were called.
    const sum = (k: keyof OptInChannel) =>
      channels.reduce((n, c) => n + ((c[k] as number | null) ?? 0), 0);
    const contacted = sum("contacted");
    const weighted = (k: "avgFirstContactSeconds" | "medianFirstContactSeconds") =>
      contacted > 0
        ? channels.reduce((n, c) => n + (c[k] ?? 0) * c.contacted, 0) / contacted
        : null;
    const total = sum("total");
    const visitors = tracked ? sum("visitors") : null;
    optIns = {
      channels,
      total: {
        source: "free_course_application",
        label: "All opt-ins",
        total,
        visitors,
        optInRate: visitors
          ? (visitorsAt("ads", "optin") + visitorsAt("organic", "optin")) / visitors
          : null,
        booked: sum("booked"),
        bookRate: total > 0 ? sum("booked") / total : null,
        ...funnel(sum("dialed"), sum("answered"), sum("closed"), total),
        contacted,
        within5: sum("within5"),
        waiting: total - contacted,
        avgFirstContactSeconds: weighted("avgFirstContactSeconds"),
        medianFirstContactSeconds: weighted("medianFirstContactSeconds"),
      },
    };

    adFunnel = FUNNEL_STEPS.ads.map((s) => ({
      step: s.step,
      label: s.label,
      visitors: visitorsAt("ads", s.step),
    }));

    const byAd = await query<{
      source: string;
      campaign: string;
      ad: string;
      opt_ins: number;
      booked: number;
      closed: number;
      revenue: number;
    }>(
      `SELECT coalesce(nullif(attribution->>'utm_source', ''), '–') AS source,
         coalesce(nullif(attribution->>'utm_campaign', ''), '(no campaign tag)') AS campaign,
         coalesce(nullif(attribution->>'utm_content', ''), '–') AS ad,
         count(*)::int AS opt_ins,
         count(*) FILTER (WHERE status IN ('appointment', 'closed')
           OR EXISTS (SELECT 1 FROM crm_events e WHERE e.lead_id = l.id AND e.type = 'appointment'))::int AS booked,
         count(*) FILTER (WHERE status = 'closed')::int AS closed,
         coalesce(sum(close_amount) FILTER (WHERE status = 'closed'), 0)::int AS revenue
       FROM crm_leads l
       WHERE source = 'ad_free_course_application'
         AND ($1::timestamptz IS NULL OR coalesce(last_opt_in_at, created_at) >= $1::timestamptz)${upTo("coalesce(last_opt_in_at, created_at)")}
       GROUP BY 1, 2, 3 ORDER BY opt_ins DESC LIMIT 50`,
      [sinceIso]
    );
    campaigns = byAd.map((r) => ({
      source: r.source,
      campaign: r.campaign,
      ad: r.ad,
      optIns: r.opt_ins,
      booked: r.booked,
      closed: r.closed,
      revenue: r.revenue,
    }));
  }

  let dial: Stats["dial"] = null;
  if (access.dial) {
    const rows = await query<{
      source: SourceId;
      total: number;
      to_dial: number;
      dialed: number;
      answered: number;
      closed: number;
    }>(
      `WITH active AS (
         SELECT DISTINCT lead_id FROM crm_events
         WHERE type IN ('call', 'status', 'appointment')
           AND ($1::timestamptz IS NULL OR created_at >= $1::timestamptz)${upTo("created_at")}
       ), closes AS (
         SELECT DISTINCT lead_id FROM crm_events
         WHERE type = 'status' AND data->>'to' = 'closed'
           AND ($1::timestamptz IS NULL OR created_at >= $1::timestamptz)${upTo("created_at")}
       ), worked AS (
         SELECT l.*,
           (a.lead_id IS NOT NULL OR ($1::timestamptz IS NULL AND ${untilIso ? "false" : "true"}
             AND (l.status <> 'new' OR l.call_count > 0))) AS was_dialed,
           (c.lead_id IS NOT NULL OR ($1::timestamptz IS NULL AND ${untilIso ? "false" : "true"}
             AND l.status = 'closed')) AS was_closed
         FROM crm_leads l
         LEFT JOIN active a ON a.lead_id = l.id
         LEFT JOIN closes c ON c.lead_id = l.id
         WHERE l.source = 'dial_free_course'
       )
       SELECT source,
         count(*)::int AS total,
         count(*) FILTER (WHERE status = 'new' AND call_count = 0)::int AS to_dial,
         count(*) FILTER (WHERE was_dialed)::int AS dialed,
         count(*) FILTER (WHERE was_dialed AND ${leadAnswered("worked", "$2")})::int AS answered,
         count(*) FILTER (WHERE was_closed AND status = 'closed')::int AS closed
       FROM worked GROUP BY source`,
      [sinceIso, answeredIds]
    );
    const bySource = SOURCE_IDS.filter((s) => !isOptInSource(s)).map(
      (source) => {
        const r = rows.find((x) => x.source === source);
        const [d, a, c] = [r?.dialed ?? 0, r?.answered ?? 0, r?.closed ?? 0];
        return { source, total: r?.total ?? 0, toDial: r?.to_dial ?? 0, ...funnel(d, a, c, d) };
      }
    );
    const sum = (k: "total" | "toDial" | "dialed" | "answered" | "closed") =>
      bySource.reduce((n, r) => n + r[k], 0);
    dial = {
      leadsInLists: sum("total"),
      toDial: sum("toDial"),
      ...funnel(sum("dialed"), sum("answered"), sum("closed"), sum("dialed")),
      bySource,
    };
  }

  const visible = SOURCE_IDS.filter((s) =>
    isOptInSource(s) ? access.applications : access.dial
  ) as string[];
  // Activity per person (and, in the row with no actor_id, the whole team).
  const board = await query<{
    actor_id: string | null;
    name: string | null;
    dials: number;
    leads_called: number;
    answered: number;
    talked: number;
    booked: number;
    no_shows: number;
    pending: number;
  }>(
    `WITH answered_leads AS MATERIALIZED (
       SELECT l.id, ${leadAnswered("l", "$3")} AS answered FROM crm_leads l WHERE l.source = ANY($2::text[])
     ), ev AS (
       SELECT e.*, l.status AS lead_status, la.answered AS lead_answered FROM crm_events e
       JOIN crm_leads l ON l.id = e.lead_id
       JOIN answered_leads la ON la.id = l.id
       WHERE e.type IN ('call', 'status') AND e.actor_id IS NOT NULL AND e.actor_id NOT IN ('website', 'webhook', 'manual')
         AND l.source = ANY($2::text[])
         AND ($1::timestamptz IS NULL OR e.created_at >= $1::timestamptz)${upTo("e.created_at")}
     )
     SELECT actor_id, max(actor_name) AS name,
       count(*) FILTER (WHERE type = 'call')::int AS dials,
       count(DISTINCT lead_id) FILTER (WHERE type = 'call')::int AS leads_called,
       count(DISTINCT lead_id) FILTER (WHERE type = 'call' AND lead_answered)::int AS answered,
       count(DISTINCT lead_id) FILTER (WHERE lead_answered)::int AS talked,
       count(DISTINCT lead_id) FILTER (WHERE type = 'status' AND data->>'to' = 'appointment')::int AS booked,
       count(DISTINCT lead_id) FILTER (WHERE type = 'status' AND data->>'to' = 'appointment'
         AND lead_status = 'no_show')::int AS no_shows,
       count(DISTINCT lead_id) FILTER (WHERE type = 'status' AND data->>'to' = 'appointment'
         AND lead_status = 'appointment')::int AS pending
     FROM ev GROUP BY ROLLUP (actor_id)`,
    [sinceIso, visible, answeredIds]
  );
  // Closes during the range that are still Closed, by closer and plan
  // (the row with is_total = true is everyone).
  const closeRows = await query<{
    id: string | null;
    name: string | null;
    source: SourceId | null;
    is_total: boolean;
    by_source: boolean;
    total: number;
    monthly: number;
    yearly: number;
    builder_yearly: number;
    monthly_amount: number;
    yearly_amount: number;
    builder_yearly_amount: number;
    amount: number;
    from_booked: number;
  }>(
    `SELECT closed_by_id AS id, max(closed_by_name) AS name, source,
       GROUPING(closed_by_id, source) = 3 AS is_total,
       GROUPING(closed_by_id) = 1 AND GROUPING(source) = 0 AS by_source,
       count(*)::int AS total,
       count(*) FILTER (WHERE close_plan = 'monthly')::int AS monthly,
       count(*) FILTER (WHERE close_plan = 'yearly')::int AS yearly,
       count(*) FILTER (WHERE close_plan = 'builder_yearly')::int AS builder_yearly,
       coalesce(sum(close_amount) FILTER (WHERE close_plan = 'monthly'), 0)::int AS monthly_amount,
       coalesce(sum(close_amount) FILTER (WHERE close_plan = 'yearly'), 0)::int AS yearly_amount,
       coalesce(sum(close_amount) FILTER (WHERE close_plan = 'builder_yearly'), 0)::int AS builder_yearly_amount,
       coalesce(sum(close_amount), 0)::int AS amount,
       count(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM crm_events e WHERE e.lead_id = crm_leads.id AND e.type = 'status'
           AND e.data->>'to' = 'appointment' AND e.created_at <= coalesce(crm_leads.closed_at, now())
       ))::int AS from_booked
     FROM crm_leads
     WHERE status = 'closed' AND source = ANY($2::text[])
       AND ($1::timestamptz IS NULL OR coalesce(closed_at, updated_at) >= $1::timestamptz)${upTo("coalesce(closed_at, updated_at)")}
     GROUP BY GROUPING SETS ((closed_by_id), (source), ())`,
    [sinceIso, visible]
  );
  const split = (r?: { total: number; monthly: number; yearly: number; builder_yearly: number }): CloseSplit => ({
    total: r?.total ?? 0,
    monthly: r?.monthly ?? 0,
    yearly: r?.yearly ?? 0,
    builderYearly: r?.builder_yearly ?? 0,
    unknown: (r?.total ?? 0) - (r?.monthly ?? 0) - (r?.yearly ?? 0) - (r?.builder_yearly ?? 0),
  });
  const closerRows = closeRows.filter((r) => !r.is_total && !r.by_source);
  const totalClose = closeRows.find((r) => r.is_total);

  // Callbacks with a time that are due by the end of tomorrow (UTC), so
  // every time zone's "today" is covered; the page picks out today's.
  const callbackRows = await query<LeadRow>(
    `SELECT * FROM crm_leads
     WHERE status = 'callback' AND appointment_at IS NOT NULL AND source = ANY($1::text[])
       AND appointment_at < date_trunc('day', now()) + interval '2 days'
     ORDER BY appointment_at LIMIT 200`,
    [visible]
  );
  const callbacks = callbackRows.map(toLead);

  const claims = await query<{ id: string; name: string | null; claimed: number; closed: number }>(
    `SELECT claimed_by_id AS id, max(claimed_by_name) AS name, count(*)::int AS claimed,
       count(*) FILTER (WHERE status = 'closed')::int AS closed
     FROM crm_leads
     WHERE claimed_by_id IS NOT NULL AND source = ANY($2::text[])
       AND ($1::timestamptz IS NULL OR claimed_at >= $1::timestamptz)${upTo("claimed_at")}
     GROUP BY claimed_by_id`,
    [sinceIso, visible]
  );
  // Speed to lead per person: opt-ins in the range, credited to whoever made
  // the first call or move after the (latest) opt-in.
  const speed = access.applications
    ? await query<{ id: string; avg_s: number; n: number }>(
        `SELECT f.actor_id AS id, avg(extract(epoch FROM l.first_contact_at - l.opt_at))::float AS avg_s,
           count(*)::int AS n
         FROM (SELECT *, coalesce(last_opt_in_at, created_at) AS opt_at FROM crm_leads) l
         JOIN LATERAL (
           SELECT actor_id FROM crm_events e
           WHERE e.lead_id = l.id AND e.type IN ('call', 'status') AND e.actor_id IS NOT NULL
             AND e.actor_id NOT IN ('website', 'webhook', 'manual') AND e.created_at >= l.opt_at
           ORDER BY e.created_at LIMIT 1
         ) f ON true
         WHERE l.source = ANY($2::text[]) AND l.first_contact_at >= l.opt_at
           AND ($1::timestamptz IS NULL OR l.opt_at >= $1::timestamptz)${upTo("l.opt_at")}
         GROUP BY f.actor_id`,
        [sinceIso, OPT_IN_SOURCES]
      )
    : [];
  // Active team members show up even before their first dial.
  const members = await query<{ id: string; name: string }>(
    `SELECT id::text AS id, name FROM crm_users WHERE status = 'active'`
  );

  const people = new Map<string, LeaderboardRow>();
  const person = (id: string, name: string | null) => {
    let row = people.get(id);
    if (!row) {
      row = {
        actorId: id,
        name: name || (id === "owner" ? "Owner" : "Unknown"),
        dials: 0, leadsCalled: 0, answered: 0, answerRate: null,
        booked: 0, noShows: 0, showRate: null, closes: 0, monthly: 0, yearly: 0, builderYearly: 0,
        claimed: 0, claimedClosed: 0, closeRate: null,
        avgSpeedSeconds: null, speedLeads: 0,
      };
      people.set(id, row);
    }
    return row;
  };
  for (const m of members) person(m.id, m.name);
  for (const r of board) {
    if (r.actor_id === null) continue;
    const row = person(r.actor_id, r.name);
    const happened = r.booked - r.pending;
    Object.assign(row, {
      dials: r.dials,
      leadsCalled: r.leads_called,
      answered: r.answered,
      booked: r.booked,
      noShows: r.no_shows,
      showRate: happened > 0 ? (happened - r.no_shows) / happened : null,
    });
  }
  for (const c of closerRows) {
    if (c.id === null) continue;
    const row = person(c.id, c.name);
    row.closes = c.total;
    row.monthly = c.monthly;
    row.yearly = c.yearly;
    row.builderYearly = c.builder_yearly;
  }
  for (const c of claims) {
    const row = person(c.id, c.name);
    row.claimed = c.claimed;
    row.claimedClosed = c.closed;
  }
  for (const r of speed) {
    const row = people.get(r.id);
    if (row) {
      row.avgSpeedSeconds = r.avg_s;
      row.speedLeads = r.n;
    }
  }
  const leaderboard = [...people.values()]
    .map((r) => ({
      ...r,
      answerRate: r.leadsCalled > 0 ? r.answered / r.leadsCalled : null,
      closeRate: r.claimed > 0 ? r.claimedClosed / r.claimed : null,
    }))
    .sort((a, b) => b.closes - a.closes || b.booked - a.booked || b.dials - a.dials);

  const all = board.find((r) => r.actor_id === null);
  const t = optIns?.total;
  const closes = split(totalClose);
  const happened = (all?.booked ?? 0) - (all?.pending ?? 0);
  const team: TeamSummary = {
    optIns: t ? t.total : null,
    dials: all?.dials ?? 0,
    leadsCalled: all?.leads_called ?? 0,
    answered: all?.answered ?? 0,
    answerRate: all && all.leads_called > 0 ? all.answered / all.leads_called : null,
    booked: all?.booked ?? 0,
    noShows: all?.no_shows ?? 0,
    showRate: happened > 0 ? (happened - (all?.no_shows ?? 0)) / happened : null,
    closes,
    bookRate: all && all.answered > 0 ? all.booked / all.answered : null,
    talked: Math.max(all?.talked ?? 0, closes.total),
    closeRate: closes.total > 0 || (all?.talked ?? 0) > 0
      ? closes.total / Math.max(all?.talked ?? 0, closes.total)
      : null,
    optInClosed: t ? t.closed : null,
    optInCloseRate: t && t.total > 0 ? t.closed / t.total : null,
    closesFromBooked: totalClose?.from_booked ?? 0,
    closesDirect: closes.total - (totalClose?.from_booked ?? 0),
    bookedCloseRate: happened > 0 ? Math.min(1, (totalClose?.from_booked ?? 0) / happened) : null,
    avgFirstContactSeconds: t?.avgFirstContactSeconds ?? null,
    within5Rate: t && t.total > 0 ? t.within5 / t.total : null,
    waiting: t ? t.waiting : null,
  };

  if (!owner) {
    return {
      range, team, leaderboard, callbacks,
      revenue: null, optIns: null, adFunnel: null, campaigns: null, dial: null, organicByApp: null,
    };
  }

  const [costs, partners, ticketRows] = await Promise.all([
    closerCosts(sinceIso, untilIso),
    partnerMoney(sinceIso, untilIso),
    query<{ high: boolean; n: number; cash: string | number; price: string | number }>(
      `SELECT cust_status = 'high_closed' AS high, count(*)::int AS n,
         coalesce(sum(cust_cash_collected), 0) AS cash, coalesce(sum(cust_close_price), 0) AS price
       FROM crm_leads
       WHERE cust_status IN ('mid_closed', 'high_closed') AND cust_closed_at IS NOT NULL
         AND ($1::timestamptz IS NULL OR cust_closed_at >= $1::timestamptz)
         AND ($2::timestamptz IS NULL OR cust_closed_at < $2::timestamptz)
       GROUP BY 1`,
      [sinceIso, untilIso]
    ),
  ]);
  const partnerProfit = partners.reduce((n, p) => n + p.profit, 0);
  const tMid = ticketRows.find((r) => !r.high);
  const tHigh = ticketRows.find((r) => r.high);
  const ticket = {
    mid: Number(tMid?.cash ?? 0),
    high: Number(tHigh?.cash ?? 0),
    midCount: tMid?.n ?? 0,
    highCount: tHigh?.n ?? 0,
    cash: Number(tMid?.cash ?? 0) + Number(tHigh?.cash ?? 0),
    price: Number(tMid?.price ?? 0) + Number(tHigh?.price ?? 0),
  };
  const paySource = new Map<SourceId, number>();
  if (costs.byLead.size > 0) {
    const leadSources = await query<{ id: string; source: SourceId }>(
      `SELECT id::text AS id, source FROM crm_leads WHERE id::text = ANY($1::text[])`,
      [[...costs.byLead.keys()]]
    );
    for (const l of leadSources) paySource.set(l.source, (paySource.get(l.source) ?? 0) + (costs.byLead.get(l.id) ?? 0));
  }
  const revenue: Revenue = {
    closerPay: costs.total,
    adjustments: costs.adjustments,
    profit: (totalClose?.amount ?? 0) + ticket.cash + partnerProfit - costs.total,
    ticket,
    noRate: costs.noRate,
    closesTotal: totalClose?.amount ?? 0,
    partnerProfit,
    partners,
    total: (totalClose?.amount ?? 0) + ticket.cash + partnerProfit,
    closes,
    monthlyAmount: totalClose?.monthly_amount ?? 0,
    yearlyAmount: totalClose?.yearly_amount ?? 0,
    builderYearlyAmount: totalClose?.builder_yearly_amount ?? 0,
    byCloser: [
      ...closerRows.map((r) => ({
        name: r.name || (r.id === "owner" ? "Owner" : "Unknown"),
        closes: split(r),
        amount: r.amount,
        pay: costs.byUser.get(r.id ?? "")?.pay ?? 0,
      })),
      // Pay with no close in the time frame (e.g. an adjustment).
      ...[...costs.byUser.entries()]
        .filter(([id, u]) => u.pay !== 0 && !closerRows.some((r) => r.id === id))
        .map(([, u]) => ({ name: u.name, closes: split(), amount: 0, pay: u.pay })),
    ]
      .sort((a, b) => b.amount - a.amount),
    bySource: SOURCE_IDS.map((source) => {
      const r = closeRows.find((x) => x.by_source && x.source === source);
      return {
        source,
        label: SOURCES.find((x) => x.id === source)!.label,
        closes: split(r),
        amount: r?.amount ?? 0,
        pay: paySource.get(source) ?? 0,
      };
    }).filter((r) => visible.includes(r.source)),
  };
  // Organic opt-ins by app: TikTok and Instagram open links in their own
  // in-app browsers, which name themselves in the user agent.
  const organicByApp = access.applications
    ? await query<{ app: string; opt_ins: number; booked: number; closed: number }>(
        `SELECT CASE
             WHEN ua ~* '(musical_ly|bytedancewebview|tiktok|trill_)' THEN 'TikTok'
             WHEN ua ~* 'instagram' THEN 'Instagram'
             WHEN ua ~* '(fban|fbav|fb_iab)' THEN 'Facebook'
             WHEN ua ~* 'snapchat' THEN 'Snapchat'
             WHEN ua ~* 'youtube' THEN 'YouTube'
             WHEN ua = '' THEN 'Unknown (before tracking)'
             ELSE 'Regular browser (link copied, Google, etc.)'
           END AS app,
           count(*)::int AS opt_ins,
           count(*) FILTER (WHERE status IN ('appointment', 'closed')
             OR EXISTS (SELECT 1 FROM crm_events e WHERE e.lead_id = l.id AND e.type = 'appointment'))::int AS booked,
           count(*) FILTER (WHERE status = 'closed')::int AS closed
         FROM (SELECT *, coalesce(attribution->>'user_agent', '') AS ua,
                 coalesce(last_opt_in_at, created_at) AS opt_at FROM crm_leads) l
         WHERE source = 'free_course_application'
           AND ($1::timestamptz IS NULL OR opt_at >= $1::timestamptz)${upTo("opt_at")}
         GROUP BY 1 ORDER BY opt_ins DESC`,
        [sinceIso]
      ).then((rows) => rows.map((r) => ({ app: r.app, optIns: r.opt_ins, booked: r.booked, closed: r.closed })))
    : null;
  return { range, team, leaderboard, callbacks, revenue, optIns, adFunnel, campaigns, dial, organicByApp };
}

// ---- Calls to the Twilio number (leads calling back) ------------------------

// The lead a caller is, by phone number: the most recently active one if the
// same number is on several lists.
export async function findLeadByPhone(e164: string): Promise<Lead | null> {
  const rows = await query<LeadRow>(
    `SELECT * FROM crm_leads WHERE phone_e164 = $1
     ORDER BY coalesce(last_called_at, last_opt_in_at, created_at) DESC LIMIT 1`,
    [e164]
  );
  return rows[0] ? toLead(rows[0]) : null;
}

// Who to ring first: whoever last called this lead, else whoever claimed it.
export async function lastCallerOf(leadId: string): Promise<string | null> {
  const rows = await query<{ actor_id: string | null }>(
    `SELECT actor_id FROM crm_events
     WHERE lead_id = $1 AND type = 'call' AND actor_id IS NOT NULL
     ORDER BY created_at DESC LIMIT 1`,
    [leadId]
  );
  if (rows[0]?.actor_id) return rows[0].actor_id;
  const lead = await getLead(leadId);
  return lead?.claimedById ?? null;
}

// Starts tracking a call. Returns false if Twilio already told us about it.
export async function startInboundCall(callSid: string, leadId: string | null, from: string) {
  const rows = await query(
    `INSERT INTO crm_inbound_calls (call_sid, lead_id, from_number)
     VALUES ($1, $2, $3) ON CONFLICT (call_sid) DO NOTHING RETURNING call_sid`,
    [callSid, leadId, from]
  );
  return rows.length > 0;
}

export type InboundCall = {
  callSid: string;
  leadId: string | null;
  from: string;
  status: string;
};

export async function getInboundCall(callSid: string): Promise<InboundCall | null> {
  const rows = await query<{ call_sid: string; lead_id: string | null; from_number: string; status: string }>(
    `SELECT call_sid, lead_id, from_number, status FROM crm_inbound_calls WHERE call_sid = $1`,
    [callSid]
  );
  const r = rows[0];
  return r ? { callSid: r.call_sid, leadId: r.lead_id, from: r.from_number, status: r.status } : null;
}

// Marks the call missed (once). Returns true only the first time, so the
// Slack/Discord alert goes out once per call.
export async function markInboundMissed(callSid: string): Promise<boolean> {
  const rows = await query<{ lead_id: string | null }>(
    `UPDATE crm_inbound_calls SET status = 'missed'
     WHERE call_sid = $1 AND status = 'ringing' RETURNING lead_id`,
    [callSid]
  );
  if (!rows.length) return false;
  const leadId = rows[0].lead_id;
  if (leadId) {
    await query(
      `UPDATE crm_leads SET missed_call_at = now(), missed_call_sid = $2,
         missed_voicemail_sid = NULL, updated_at = now()
       WHERE id = $1`,
      [leadId, callSid]
    );
    await addEvent(leadId, "inbound", { result: "missed", callSid });
  }
  return true;
}

// Someone picked up in the CRM. Credited to them, and the missed-call flag
// on the lead clears.
export async function markInboundAnswered(callSid: string | null, leadId: string, actor: Actor) {
  if (callSid) {
    await query(
      `UPDATE crm_inbound_calls SET status = 'answered', answered_by_name = $2
       WHERE call_sid = $1 AND status = 'ringing'`,
      [callSid, actor.name]
    );
  }
  await query(
    `UPDATE crm_leads SET missed_call_at = NULL, missed_call_sid = NULL,
       missed_voicemail_sid = NULL, updated_at = now(),
       live_call_sid = $2, live_call_by_id = $3, live_call_by_name = $4,
       live_call_state = 'live', live_call_at = now()
     WHERE id = $1`,
    [leadId, callSid, actor.id, actor.name]
  );
  await markFirstContact(leadId);
  await addEvent(leadId, "inbound", { result: "answered" }, actor);
}

// A voicemail finished recording. Attached to the lead if this is still its
// latest missed call.
export async function saveVoicemail(callSid: string, recordingSid: string, seconds: number) {
  const rows = await query<{ lead_id: string | null }>(
    `UPDATE crm_inbound_calls SET recording_sid = $2, recording_seconds = $3
     WHERE call_sid = $1 RETURNING lead_id`,
    [callSid, recordingSid, seconds]
  );
  const leadId = rows[0]?.lead_id;
  if (leadId) {
    await query(
      `UPDATE crm_leads SET missed_voicemail_sid = $2, updated_at = now()
       WHERE id = $1 AND missed_call_sid = $3`,
      [leadId, recordingSid, callSid]
    );
    await addEvent(leadId, "inbound", { result: "voicemail", seconds: String(seconds) });
  }
  return leadId ?? null;
}

export async function voicemailSidFor(leadId: string): Promise<string | null> {
  const rows = await query<{ missed_voicemail_sid: string | null }>(
    `SELECT missed_voicemail_sid FROM crm_leads WHERE id = $1`,
    [leadId]
  );
  return rows[0]?.missed_voicemail_sid ?? null;
}

// Twilio says the lead picked up (outbound) or the call ended. `sid` is the
// call id saved by recordCall / markInboundAnswered.
export async function markLiveCallAnswered(sid: string) {
  await query(
    `UPDATE crm_leads SET live_call_state = 'live', live_call_at = now()
     WHERE live_call_sid = $1 AND live_call_state = 'dialing'`,
    [sid]
  );
}

export async function endLiveCall(sid: string) {
  await query(
    `UPDATE crm_leads SET live_call_sid = NULL, live_call_by_id = NULL, live_call_by_name = NULL,
       live_call_state = NULL, live_call_at = NULL, live_call_room = NULL
     WHERE live_call_sid = $1`,
    [sid]
  );
}

// The conference room a dialer call runs in (listen-in on; owner, Dec 16 2026).
export async function setLiveCallRoom(sid: string, room: string) {
  await query(`UPDATE crm_leads SET live_call_room = $2 WHERE live_call_sid = $1`, [sid, room]);
}

// The live call in this room, if it's still going: the dialer's CallSid (to
// coach) and who's on it.
export async function liveRoom(room: string): Promise<{ sid: string; byName: string; leadName: string } | null> {
  const rows = await query<{ sid: string; by_name: string | null; name: string }>(
    `SELECT live_call_sid AS sid, live_call_by_name AS by_name, name FROM crm_leads
     WHERE live_call_room = $1 AND live_call_state IN ('dialing', 'live') AND live_call_at > now() - interval '4 hours'
     LIMIT 1`,
    [room]
  );
  return rows[0] ? { sid: rows[0].sid, byName: rows[0].by_name || "Someone", leadName: rows[0].name || "a lead" } : null;
}

// Block or unblock a lead's phone number. Applies to every lead with the same
// number, so a duplicate lead can't get through either.
export async function setBlocked(id: string, blocked: boolean, actor: Actor): Promise<Lead | null> {
  const lead = await getLead(id);
  if (!lead) return null;
  if (Boolean(lead.blockedAt) === blocked) return lead;
  const sameNumber = lead.phoneE164
    ? `(id = $1 OR phone_e164 = $4)`
    : `id = $1`;
  await query(
    `UPDATE crm_leads SET blocked_at = CASE WHEN $2 THEN now() ELSE NULL END,
       blocked_by_name = CASE WHEN $2 THEN $3 ELSE NULL END, updated_at = now()
     WHERE ${sameNumber}`,
    lead.phoneE164 ? [id, blocked, actor.name, lead.phoneE164] : [id, blocked, actor.name]
  );
  await addEvent(id, "block", { action: blocked ? "blocked" : "unblocked" }, actor);
  return getLead(id);
}

// Is this number blocked on any lead? (Calls coming in.)
export async function isNumberBlocked(e164: string): Promise<boolean> {
  if (!e164) return false;
  const rows = await query(`SELECT 1 FROM crm_leads WHERE phone_e164 = $1 AND blocked_at IS NOT NULL LIMIT 1`, [e164]);
  return rows.length > 0;
}

// A CRM call's recording is ready (Twilio recording callback). `callSid` is
// the dialer's call, saved on the "call" event by recordCall.
export async function attachCallRecording(callSid: string, recordingSid: string, seconds: number) {
  await query(
    `UPDATE crm_events SET data = data || jsonb_build_object('recordingSid', $2::text, 'recordingSeconds', $3::text)
     WHERE type = 'call' AND data->>'callSid' = $1`,
    [callSid, recordingSid, String(seconds)]
  );
}

// The recording on one call in a lead's history, if any.
export async function callRecordingSid(leadId: string, eventId: number): Promise<string | null> {
  const rows = await query<{ sid: string | null }>(
    `SELECT data->>'recordingSid' AS sid FROM crm_events WHERE id = $2 AND lead_id = $1 AND type = 'call'`,
    [leadId, eventId]
  );
  return rows[0]?.sid ?? null;
}

export type LiveCallRow = { leadId: string; leadName: string; call: LiveCall; room: string | null };

// Every call happening right now (ringing or connected), longest first, for
// the Dashboard's "On calls now" box (owner, Dec 16 2026).
export async function liveCalls(): Promise<LiveCallRow[]> {
  const rows = await query<LeadRow>(
    `SELECT * FROM crm_leads WHERE live_call_state IN ('dialing', 'live')
       AND live_call_at > now() - interval '4 hours'`
  );
  return rows
    .map((row) => ({
      leadId: row.id,
      leadName: row.name || row.phone || "a lead",
      call: liveCallOf(row),
      room: row.live_call_room ?? null,
    }))
    .filter((r): r is LiveCallRow => r.call !== null)
    .sort((a, b) => a.call.since.localeCompare(b.call.since));
}
