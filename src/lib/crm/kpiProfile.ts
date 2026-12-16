import "server-only";

import { SOURCES, STATUSES, isOptInSource, type SourceId } from "./constants";
import { PERSON_ANSWERED, TALKED } from "./answered";
import { query } from "./db";
import { COUNTS, KPI, PERSON, SPAM_DIALED, findBursts, type Burst } from "./kpis";

// One person's KPI analytics (KPIs tab → click their name; owner, Nov 29
// 2026): where the leads they dialed came from, how long they talked, what
// came of it, and every recent call. Talk time comes from call recordings,
// which started Nov 23 2026.

const TZ = "America/New_York";

export type KpiProfile = {
  name: string;
  totals: {
    calls: number;
    people: number;
    counted: number;
    connected: number;
    conversations: number;
    talkSeconds: number;
    recordedSeconds: number;
    avgConversation: number | null;
    longest: number;
    booked: number;
    closes: number;
    firstCalls: number; // opt-ins they were the first to call
    medianSpeedSeconds: number | null; // opt-in → that first call
  };
  bySource: {
    source: string;
    label: string;
    calls: number;
    people: number;
    connected: number;
    conversations: number;
    talkSeconds: number;
    booked: number;
    closes: number;
  }[];
  stages: { label: string; people: number }[];
  lengths: { label: string; calls: number }[];
  notCounted: { label: string; calls: number }[];
  hours: { hour: number; calls: number; connected: number }[];
  days: { date: string; calls: number; people: number; counted: number; connected: number; conversations: number; talkSeconds: number }[];
  outcomes: { label: string; leads: number }[];
  bursts: Burst[];
  calls: {
    id: number;
    leadId: string;
    name: string;
    list: string;
    at: string;
    seconds: number | null;
    ring: number | null;
    recording: boolean;
    person: boolean;
    counts: boolean;
  }[];
};

type Row = {
  id: string | number;
  lead_id: string;
  name: string;
  source: SourceId;
  person: string;
  at: string | Date;
  d: string;
  h: number;
  seconds: number | null;
  ring: number | null;
  recording: boolean;
  connected: boolean;
  talked: boolean;
  counts: boolean;
  waiting: boolean;
  spam: boolean;
  stage: string | null;
  opt_at: string | Date;
  first_since_optin: boolean;
};

const labelOf = (source: string) => SOURCES.find((s) => s.id === source)?.label ?? source;
const statusLabel = (id: string) => STATUSES.find((s) => s.id === id)?.label ?? id;
const distinct = (rows: Row[]) => new Set(rows.map((r) => r.person)).size;
const isConversation = (r: Row) => r.talked;
const talk = (rows: Row[]) => rows.filter(isConversation).reduce((n, r) => n + (r.seconds ?? 0), 0);

export async function kpiProfile(
  userId: string,
  from: string | null,
  to: string,
  owner: boolean
): Promise<KpiProfile | null> {
  const [user] = await query<{ name: string }>(`SELECT name FROM crm_users WHERE id::text = $1`, [userId]);
  if (!user) return null;

  const range = (col: string) => `($2::timestamptz IS NULL OR ${col} >= $2::timestamptz) AND ${col} < $3::timestamptz`;
  const [rows, moves, closes] = await Promise.all([
    query<Row>(
      `SELECT e.id, e.lead_id::text AS lead_id, l.name, l.source, ${PERSON} AS person, e.created_at AS at,
         to_char(e.created_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS d,
         extract(hour FROM e.created_at AT TIME ZONE '${TZ}')::int AS h,
         (e.data->>'recordingSeconds')::int AS seconds,
         extract(epoch FROM coalesce((e.data->>'answeredAt')::timestamptz, (e.data->>'endAt')::timestamptz)
           - (e.data->>'ringAt')::timestamptz)::int AS ring,
         e.data ? 'recordingSid' AS recording,
         ${PERSON_ANSWERED} AS connected,
         ${TALKED} AS talked,
         ${COUNTS} AS counts,
         ${SPAM_DIALED} AS spam,
         coalesce((e.data->>'optInsWaiting')::int, 0) > 0 AS waiting,
         (SELECT s.data->>'to' FROM crm_events s WHERE s.lead_id = e.lead_id AND s.type = 'status'
            AND s.created_at < e.created_at ORDER BY s.created_at DESC LIMIT 1) AS stage,
         coalesce(l.last_opt_in_at, l.created_at) AS opt_at,
         (e.created_at >= coalesce(l.last_opt_in_at, l.created_at) AND NOT EXISTS (
            SELECT 1 FROM crm_events p WHERE p.lead_id = e.lead_id AND p.type = 'call' AND p.id < e.id
              AND p.created_at >= coalesce(l.last_opt_in_at, l.created_at))) AS first_since_optin
       FROM crm_events e JOIN crm_leads l ON l.id = e.lead_id
       WHERE e.type = 'call' AND e.actor_id = $1 AND ${range("e.created_at")}
       ORDER BY e.created_at`,
      [userId, from, to]
    ),
    query<{ lead_id: string; source: SourceId; to: string }>(
      `SELECT DISTINCT e.lead_id::text AS lead_id, l.source, e.data->>'to' AS "to"
       FROM crm_events e JOIN crm_leads l ON l.id = e.lead_id
       WHERE e.type = 'status' AND e.actor_id = $1 AND ${range("e.created_at")}`,
      [userId, from, to]
    ),
    query<{ source: SourceId }>(
      `SELECT source FROM crm_leads
       WHERE status = 'closed' AND closed_by_id = $1 AND ${range("closed_at")}`,
      [userId, from, to]
    ),
  ]);

  const conversations = rows.filter(isConversation);
  const booked = moves.filter((m) => m.to === "appointment");
  const firsts = rows.filter((r) => isOptInSource(r.source) && r.first_since_optin);
  const speeds = firsts
    .map((r) => (new Date(r.at).getTime() - new Date(r.opt_at).getTime()) / 1000)
    .sort((a, b) => a - b);
  const mid = Math.floor(speeds.length / 2);
  const median = speeds.length === 0 ? null : speeds.length % 2 ? speeds[mid] : (speeds[mid - 1] + speeds[mid]) / 2;

  const bucket = (label: string, test: (r: Row) => boolean) => ({ label, calls: rows.filter(test).length });
  const sec = (r: Row) => r.seconds ?? 0;

  // What column each person was in when first dialed in this time frame.
  const firstByPerson = new Map<string, Row>();
  for (const r of rows) if (!firstByPerson.has(r.person)) firstByPerson.set(r.person, r);
  const stageCount = new Map<string, number>();
  for (const r of firstByPerson.values()) {
    const key = statusLabel(r.stage ?? "new");
    stageCount.set(key, (stageCount.get(key) ?? 0) + 1);
  }
  const outcomeCount = new Map<string, number>();
  for (const m of moves) outcomeCount.set(m.to, (outcomeCount.get(m.to) ?? 0) + 1);

  const late = rows.filter((r) => !r.counts);
  const dates = [...new Set(rows.map((r) => r.d))].sort().reverse();

  return {
    name: user.name,
    totals: {
      calls: rows.length,
      people: distinct(rows),
      counted: distinct(rows.filter((r) => r.counts)),
      connected: distinct(rows.filter((r) => r.connected)),
      conversations: distinct(conversations),
      talkSeconds: talk(rows),
      recordedSeconds: rows.filter((r) => r.connected).reduce((n, r) => n + sec(r), 0),
      avgConversation: conversations.length ? Math.round(talk(rows) / conversations.length) : null,
      longest: rows.filter((r) => r.connected).reduce((n, r) => Math.max(n, sec(r)), 0),
      booked: new Set(booked.map((m) => m.lead_id)).size,
      closes: closes.length,
      firstCalls: firsts.length,
      medianSpeedSeconds: median === null ? null : Math.round(median),
    },
    bySource: SOURCES.map((s) => {
      const mine = rows.filter((r) => r.source === s.id);
      return {
        source: s.id as string,
        label: labelOf(s.id),
        calls: mine.length,
        people: distinct(mine),
        connected: distinct(mine.filter((r) => r.connected)),
        conversations: distinct(mine.filter(isConversation)),
        talkSeconds: talk(mine),
        booked: booked.filter((m) => m.source === s.id).length,
        closes: closes.filter((c) => c.source === s.id).length,
      };
    }).filter((s) => s.calls + s.booked + s.closes > 0),
    stages: [...stageCount].map(([label, people]) => ({ label, people })).sort((a, b) => b.people - a.people),
    lengths: [
      bucket("No answer", (r) => !r.recording),
      bucket("Voicemail / hung up", (r) => r.recording && !r.connected),
      bucket("Under 15 sec", (r) => r.connected && sec(r) < 15),
      bucket("15–29 sec", (r) => r.connected && sec(r) >= 15 && sec(r) < 30),
      bucket("30–59 sec", (r) => r.connected && sec(r) >= 30 && sec(r) < 60),
      bucket("1–3 min", (r) => r.connected && sec(r) >= 60 && sec(r) < 180),
      bucket("3–10 min", (r) => r.connected && sec(r) >= 180 && sec(r) < 600),
      bucket("10+ min", (r) => r.connected && sec(r) >= 600),
    ],
    notCounted: [
      { label: "Spam dialing (5+ people in a minute)", calls: late.filter((r) => r.spam).length },
      { label: "Past lead, opt-ins waiting", calls: late.filter((r) => r.waiting && !r.spam).length },
    ],
    hours: Array.from({ length: 24 }, (_, hour) => {
      const mine = rows.filter((r) => r.h === hour);
      return { hour, calls: mine.length, connected: mine.filter((r) => r.connected).length };
    }),
    days: dates.map((date) => {
      const mine = rows.filter((r) => r.d === date);
      return {
        date,
        calls: mine.length,
        people: distinct(mine),
        counted: distinct(mine.filter((r) => r.counts)),
        connected: distinct(mine.filter((r) => r.connected)),
        conversations: distinct(mine.filter(isConversation)),
        talkSeconds: talk(mine),
      };
    }),
    outcomes: [...outcomeCount]
      .map(([id, leads]) => ({ label: statusLabel(id), leads }))
      .sort((a, b) => b.leads - a.leads),
    bursts: owner
      ? findBursts(rows.map((r) => ({ at: new Date(r.at).getTime(), person: r.person, connected: r.connected }))).reverse()
      : [],
    calls: rows
      .slice(-200)
      .reverse()
      .map((r) => ({
        id: Number(r.id),
        leadId: r.lead_id,
        name: r.name || "No name",
        list: labelOf(r.source),
        at: new Date(r.at).toISOString(),
        seconds: r.seconds,
        ring: r.ring,
        recording: r.recording,
        person: r.connected,
        counts: r.counts,
      })),
  };
}
