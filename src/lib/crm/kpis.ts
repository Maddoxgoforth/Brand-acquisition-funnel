import "server-only";

import { PERSON_ANSWERED, TALKED, TALK_SECONDS } from "./answered";
import { OPT_IN_SOURCES } from "./constants";
import { query } from "./db";

// Closer KPIs and strikes (owner, Nov 24 2026).
//  - Daily: 100 different people dialed every day from DIALS_FROM (owner,
//    Dec 15 2026; 50 before that), weekends included (Eastern time; owner,
//    Nov 24 2026). Missing it = 1 strike.
//    From COUNT_RULES_FROM (owner, Nov 29 2026) a past lead only counts if no
//    new opt-in was waiting to be called at that moment. Any call counts no
//    matter how long it rang, unless it was spam dialing: part of a run of
//    burstPeople+ different people within burstSeconds (owner, Dec 16 2026;
//    before that it had to be answered or ring 10-15+ seconds).
//  - Talk time: 30 minutes a day (owner, Dec 17 2026; was 20 from Dec 15, 10 before) on calls that pass TALKED (answered.ts; only calls over a minute, owner Dec 16 2026). Shown, no
//    strikes (owner hasn't asked for any).
//  - Quick-dial flag (owner only sees it): 5+ different people in a minute.
//  - Plan mix: at least 30% yearly plans (Starter Yearly or Builder Yearly)
//    over each closer's last 10 closes. Checked when a week ends (Sunday,
//    Eastern) if they closed something that week; under 30% = 1 strike.
//  - Strikes expire 30 days after they're given. 3 active strikes = fired
//    (the CRM flags it; the owner decides and deactivates the account).
// Only results from KPI_START on count, so nobody gets strikes for days before
// the rules existed. Applies to active team members who can dial (not the
// owner). The owner can remove a strike (excused day) or add one by hand.
export const KPI = {
  start: "2026-11-25",
  dialsPerDay: 100,
  // Days before this keep the old goal, so the raise never gives strikes
  // for days already worked under 50 (owner, Dec 15 2026).
  dialsFrom: "2026-12-16",
  oldDialsPerDay: 50,
  yearlyShare: 0.3,
  mixWindow: 10,
  strikeDays: 30,
  strikesToFire: 3,
  countRulesFrom: "2026-11-30",
  optInGraceMinutes: 5,
  talkMinutesPerDay: 30, // owner, Dec 17 2026 (was 20 from Dec 15, 10 before)
  talkMinCallSeconds: TALK_SECONDS,
  burstPeople: 5,
  burstSeconds: 60,
} as const;

const TZ = "America/New_York";
// A "dial" = a different person called that day (owner, Nov 24 2026): calling
// the same person twice counts once. Same phone number on two leads = one
// person.
export const PERSON = "coalesce(l.phone_e164, e.lead_id::text)";
// Spam dialing (owner, Dec 16 2026): a call is in a 60-second window, started
// by one of the same person's calls, in which they dialed burstPeople+
// different people. Same rule as findBursts (the owner's quick-dial flag).
export const SPAM_DIALED = `EXISTS (
  SELECT 1 FROM crm_events s
  WHERE s.type = 'call' AND s.actor_id = e.actor_id
    AND s.created_at BETWEEN e.created_at - make_interval(secs => ${KPI.burstSeconds}) AND e.created_at
    AND (SELECT count(DISTINCT coalesce(l2.phone_e164, x.lead_id::text))
         FROM crm_events x LEFT JOIN crm_leads l2 ON l2.id = x.lead_id
         WHERE x.type = 'call' AND x.actor_id = e.actor_id
           AND x.created_at BETWEEN s.created_at AND s.created_at + make_interval(secs => ${KPI.burstSeconds})
        ) >= ${KPI.burstPeople})`;
export const COUNTS = `(e.created_at < ('${KPI.countRulesFrom}'::date)::timestamp AT TIME ZONE 'America/New_York'
  OR (NOT ${SPAM_DIALED} AND coalesce((e.data->>'optInsWaiting')::int, 0) = 0))`;
const PEOPLE_DIALED = `count(DISTINCT ${PERSON}) FILTER (WHERE ${COUNTS})::int`;

// New opt-ins (last 7 days) nobody has called yet, past the grace period, that this person
// could call (not claimed by someone else).
export async function optInsWaiting(userId: string | null): Promise<number> {
  const rows = await query<{ n: number }>(
    // Not first_contact_at: db.ts refills it from older calls, so someone who
    // opts in again can look called. Moving a lead to a No answer column
    // without calling doesn't clear it either.
    `SELECT count(*)::int AS n FROM crm_leads l
     WHERE l.source = ANY($1::text[]) AND l.status IN ('new', 'no_answer', 'no_answer_2', 'no_answer_3')
       AND l.phone_e164 IS NOT NULL AND l.blocked_at IS NULL
       AND (l.claimed_by_id IS NULL OR l.claimed_by_id = $2::text)
       AND coalesce(l.last_opt_in_at, l.created_at) < now() - make_interval(mins => $3::int)
       AND coalesce(l.last_opt_in_at, l.created_at) > now() - interval '7 days'
       AND NOT EXISTS (
         SELECT 1 FROM crm_events e WHERE e.lead_id = l.id AND e.type IN ('call', 'inbound')
           AND e.actor_id IS NOT NULL AND e.created_at >= coalesce(l.last_opt_in_at, l.created_at))`,
    [OPT_IN_SOURCES as unknown as string[], userId, KPI.optInGraceMinutes]
  );
  return rows[0]?.n ?? 0;
}

export type Burst = { start: string; end: string; people: number; connected: number };

// Runs of calls where `burstPeople`+ different people were dialed within
// `burstSeconds`. Overlapping runs are merged into one.
export function findBursts(calls: { at: number; person: string; connected: boolean }[]): Burst[] {
  const sorted = [...calls].sort((a, b) => a.at - b.at);
  const runs: [number, number][] = [];
  let from = 0;
  for (let to = 0; to < sorted.length; to++) {
    while (sorted[to].at - sorted[from].at > KPI.burstSeconds * 1000) from++;
    if (new Set(sorted.slice(from, to + 1).map((c) => c.person)).size < KPI.burstPeople) continue;
    const prev = runs[runs.length - 1];
    if (prev && from <= prev[1]) prev[1] = to;
    else runs.push([from, to]);
  }
  return runs.map(([a, b]) => {
    const run = sorted.slice(a, b + 1);
    return {
      start: new Date(run[0].at).toISOString(),
      end: new Date(run[run.length - 1].at).toISOString(),
      people: new Set(run.map((c) => c.person)).size,
      connected: new Set(run.filter((c) => c.connected).map((c) => c.person)).size,
    };
  });
}
const YEARLY_PLANS = ["yearly", "builder_yearly"];

export type Strike = {
  id: string;
  kind: "dials" | "plan_mix" | "manual";
  reason: string;
  createdAt: string;
  expiresAt: string;
  removedAt: string | null;
  removedBy: string | null;
  active: boolean;
};

export type KpiPerson = {
  userId: string;
  name: string;
  dialsToday: number; // dials that count
  dialedToday: number; // everyone dialed, counted or not
  talkToday: number; // seconds
  talkYesterday: number;
  optInsWaiting: number;
  bursts: Burst[]; // owner only, last 7 days
  dialsYesterday: number | null; // null when yesterday wasn't a workday
  weekDays: { date: string; dials: number; workday: boolean; future: boolean }[];
  mix: { yearly: number; closes: number; share: number | null };
  activeStrikes: number;
  strikes: Strike[];
};

// Today's date in Eastern time, as YYYY-MM-DD.
function etToday(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(at);
}
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Every day is a dial day, weekends included (owner, Nov 24 2026).
const isWorkday = (date: string) => date.length === 10;
const mondayOf = (date: string) => {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};
const label = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

let lastSweep = 0;

// Gives the strikes that are due: one per missed weekday and one per finished
// week under the yearly mix. Safe to run any time (each strike has a unique
// period, so it's never given twice, and a removed strike stays removed).
export async function giveDueStrikes(force = false) {
  if (!force && Date.now() - lastSweep < 10 * 60_000) return;
  lastSweep = Date.now();
  // A day is judged 15 minutes after it ends, so its last calls have ended.
  const today = etToday(new Date(Date.now() - 15 * 60_000));
  if (today <= KPI.start) return;

  // Missed dial days: every day from the start (or the day they joined)
  // through yesterday with too few dials that count.
  await query(
    `WITH days AS (
       SELECT d::date AS d FROM generate_series($1::date, $2::date - 1, interval '1 day') d
     ), people AS (
       SELECT id, (created_at AT TIME ZONE '${TZ}')::date AS joined
       FROM crm_users WHERE status = 'active' AND can_dial
     ), dials AS (
       SELECT e.actor_id, (e.created_at AT TIME ZONE '${TZ}')::date AS d, ${PEOPLE_DIALED} AS n
       FROM crm_events e LEFT JOIN crm_leads l ON l.id = e.lead_id
       WHERE e.type = 'call' AND e.created_at >= ($1::date)::timestamp AT TIME ZONE '${TZ}'
       GROUP BY 1, 2
     )
     INSERT INTO crm_strikes (user_id, kind, period, reason)
     SELECT p.id, 'dials', days.d::text,
            coalesce(x.n, 0) || ' dials that count on ' || to_char(days.d, 'Dy Mon FMDD') || ' (needs ' || (CASE WHEN days.d >= $4::date THEN $3::int ELSE $5::int END) || ')'
     FROM people p CROSS JOIN days
     LEFT JOIN dials x ON x.actor_id = p.id::text AND x.d = days.d
     WHERE days.d > p.joined AND coalesce(x.n, 0) < (CASE WHEN days.d >= $4::date THEN $3::int ELSE $5::int END)
     ON CONFLICT (user_id, kind, period) DO NOTHING`,
    [KPI.start, today, KPI.dialsPerDay, KPI.dialsFrom, KPI.oldDialsPerDay]
  );

  // Plan mix, checked for each finished week (Mon–Sun) since the start.
  const closes = await query<{ user_id: string; plan: string; day: string }>(
    `SELECT l.closed_by_id AS user_id, l.close_plan AS plan,
            to_char((l.closed_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day
     FROM crm_leads l JOIN crm_users u ON u.id::text = l.closed_by_id
     WHERE l.status = 'closed' AND l.closed_at IS NOT NULL AND l.close_plan IS NOT NULL
       AND u.status = 'active' AND u.can_dial
       AND l.closed_at >= ($1::date)::timestamp AT TIME ZONE '${TZ}'
     ORDER BY l.closed_at`,
    [KPI.start]
  );
  const byUser = new Map<string, { plan: string; day: string }[]>();
  for (const c of closes) {
    if (!byUser.has(c.user_id)) byUser.set(c.user_id, []);
    byUser.get(c.user_id)!.push(c);
  }
  const thisMonday = mondayOf(today);
  for (const [userId, list] of byUser) {
    for (let monday = mondayOf(KPI.start); monday < thisMonday; monday = addDays(monday, 7)) {
      const sunday = addDays(monday, 6);
      const upTo = list.filter((c) => c.day <= sunday);
      if (!upTo.some((c) => c.day >= monday)) continue; // no new closes that week
      const window = upTo.slice(-KPI.mixWindow);
      if (window.length < KPI.mixWindow) continue;
      const yearly = window.filter((c) => YEARLY_PLANS.includes(c.plan)).length;
      if (yearly / window.length >= KPI.yearlyShare) continue;
      await query(
        `INSERT INTO crm_strikes (user_id, kind, period, reason) VALUES ($1, 'plan_mix', $2, $3)
         ON CONFLICT (user_id, kind, period) DO NOTHING`,
        [
          userId,
          monday,
          `Only ${yearly} of last ${window.length} closes were yearly (${Math.round((yearly / window.length) * 100)}%, needs 30%) — week of ${label(monday)}`,
        ]
      );
    }
  }
}

export async function kpiReport(onlyUserId: string | null): Promise<{ rules: typeof KPI; today: string; people: KpiPerson[] }> {
  await giveDueStrikes();
  const today = etToday();
  const monday = mondayOf(today);
  const yesterday = addDays(today, -1);

  const people = await query<{ id: string; name: string; apps: boolean }>(
    `SELECT id::text AS id, name, can_applications AS apps FROM crm_users
     WHERE status = 'active' AND can_dial AND ($1::text IS NULL OR id::text = $1)
     ORDER BY name`,
    [onlyUserId]
  );
  if (!people.length) return { rules: KPI, today, people: [] };
  const ids = people.map((p) => p.id);

  const [dials, closes, strikes] = await Promise.all([
    query<{ actor_id: string; d: string; n: number; dialed: number; talk: number }>(
      `SELECT e.actor_id, to_char((e.created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS d, ${PEOPLE_DIALED} AS n,
         count(DISTINCT ${PERSON})::int AS dialed,
         coalesce(sum((e.data->>'recordingSeconds')::int)
           FILTER (WHERE ${TALKED}), 0)::int AS talk
       FROM crm_events e LEFT JOIN crm_leads l ON l.id = e.lead_id
       WHERE e.type = 'call' AND e.actor_id = ANY($1::text[])
         AND e.created_at >= ($2::date)::timestamp AT TIME ZONE '${TZ}'
       GROUP BY 1, 2`,
      [ids, yesterday < monday ? yesterday : monday]
    ),
    query<{ user_id: string; plan: string }>(
      `SELECT closed_by_id AS user_id, close_plan AS plan FROM crm_leads
       WHERE status = 'closed' AND close_plan IS NOT NULL AND closed_by_id = ANY($1::text[])
         AND closed_at >= ($2::date)::timestamp AT TIME ZONE '${TZ}'
       ORDER BY closed_at`,
      [ids, KPI.start]
    ),
    query<{
      id: string; user_id: string; kind: Strike["kind"]; reason: string;
      created_at: string | Date; removed_at: string | Date | null; removed_by: string | null;
    }>(
      `SELECT id::text AS id, user_id::text AS user_id, kind, reason, created_at, removed_at, removed_by
       FROM crm_strikes WHERE user_id::text = ANY($1::text[])
         AND created_at > now() - interval '90 days'
       ORDER BY created_at DESC`,
      [ids]
    ),
  ]);

  const count = (id: string, d: string) => dials.find((x) => x.actor_id === id && x.d === d)?.n ?? 0;
  const iso = (v: string | Date) => new Date(v).toISOString();
  const onDay = (id: string, d: string) => dials.find((x) => x.actor_id === id && x.d === d);
  const waiting = new Map(await Promise.all(ids.map(async (id) => [id, await optInsWaiting(id)] as const)));
  const recent =
    onlyUserId === null
      ? await query<{ actor_id: string; at: string | Date; person: string; connected: boolean }>(
          `SELECT e.actor_id, e.created_at AS at, ${PERSON} AS person,
             ${PERSON_ANSWERED} AS connected
           FROM crm_events e LEFT JOIN crm_leads l ON l.id = e.lead_id
           WHERE e.type = 'call' AND e.actor_id = ANY($1::text[]) AND e.created_at > now() - interval '7 days'`,
          [ids]
        )
      : [];

  return {
    rules: KPI,
    today,
    people: people.map((p) => {
      const mine = closes.filter((c) => c.user_id === p.id).slice(-KPI.mixWindow);
      const yearly = mine.filter((c) => YEARLY_PLANS.includes(c.plan)).length;
      const list: Strike[] = strikes
        .filter((s) => s.user_id === p.id)
        .map((s) => {
          const expires = new Date(new Date(s.created_at).getTime() + KPI.strikeDays * 86400_000);
          return {
            id: s.id,
            kind: s.kind,
            reason: s.reason,
            createdAt: iso(s.created_at),
            expiresAt: expires.toISOString(),
            removedAt: s.removed_at ? iso(s.removed_at) : null,
            removedBy: s.removed_by,
            active: !s.removed_at && expires.getTime() > Date.now(),
          };
        });
      return {
        userId: p.id,
        name: p.name,
        dialsToday: count(p.id, today),
        dialedToday: onDay(p.id, today)?.dialed ?? 0,
        talkToday: onDay(p.id, today)?.talk ?? 0,
        talkYesterday: onDay(p.id, yesterday)?.talk ?? 0,
        optInsWaiting: p.apps ? (waiting.get(p.id) ?? 0) : 0,
        bursts: findBursts(
          recent
            .filter((c) => c.actor_id === p.id)
            .map((c) => ({ at: new Date(c.at).getTime(), person: c.person, connected: c.connected }))
        ).reverse(),
        dialsYesterday: isWorkday(yesterday) ? count(p.id, yesterday) : null,
        weekDays: Array.from({ length: 7 }, (_, i) => {
          const d = addDays(monday, i);
          return { date: d, dials: count(p.id, d), workday: isWorkday(d), future: d > today };
        }),
        mix: { yearly, closes: mine.length, share: mine.length ? yearly / mine.length : null },
        activeStrikes: list.filter((s) => s.active).length,
        strikes: list,
      };
    }),
  };
}

export async function addStrike(userId: string, reason: string) {
  await query(
    `INSERT INTO crm_strikes (user_id, kind, period, reason) VALUES ($1, 'manual', gen_random_uuid()::text, $2)`,
    [userId, reason.slice(0, 300)]
  );
}

export async function setStrikeRemoved(id: string, removed: boolean, by: string) {
  await query(
    `UPDATE crm_strikes SET removed_at = CASE WHEN $2 THEN now() ELSE NULL END,
            removed_by = CASE WHEN $2 THEN $3 ELSE NULL END
     WHERE id = $1`,
    [id, removed, by]
  );
}
