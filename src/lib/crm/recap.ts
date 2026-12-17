import "server-only";

import { PERSON_ANSWERED } from "./answered";
import { OPT_IN_SOURCES, SPEED_TO_LEAD_SECONDS, planLabel } from "./constants";
import { query } from "./db";
import { KPI, kpiReport } from "./kpis";

// The nightly Discord recap (owner, Dec 16 2026). Zapier's "Daily sales
// recap → #daily-metrics" workflow fetches this text at 11:45 PM ET and posts
// it (GET /api/crm/recap with the DAILY_RECAP_KEY header). It used to read
// the Discord channels and broke when the opt-in posts were renamed, so it
// said 0 every day; now every number comes straight from the CRM.
// Counts only: no opt-in names (owner).

const TZ = "America/New_York";
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const mins = (s: number) => `${Math.round(s / 60)} min`;

function etDay(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(at);
}

export async function dailyRecap(day = etDay()): Promise<string> {
  // The ET day as [start, end).
  const span = `($1::date)::timestamp AT TIME ZONE '${TZ}'`;
  const spanEnd = `($1::date + 1)::timestamp AT TIME ZONE '${TZ}'`;
  const inDay = (col: string) => `${col} >= ${span} AND ${col} < ${spanEnd}`;

  const [optins, speed, calls, base44, ticket, booked, upcoming, kpi] = await Promise.all([
    query<{ source: string; n: number }>(
      `SELECT source, count(*)::int AS n FROM crm_leads
       WHERE source = ANY($2::text[]) AND ${inDay("coalesce(last_opt_in_at, created_at)")}
       GROUP BY source`,
      [day, OPT_IN_SOURCES as unknown as string[]]
    ),
    query<{ total: number; called: number; fast: number; avg: number | null; median: number | null }>(
      `WITH o AS (
         SELECT coalesce(last_opt_in_at, created_at) AS at, first_contact_at FROM crm_leads
         WHERE source = ANY($2::text[]) AND ${inDay("coalesce(last_opt_in_at, created_at)")}
       ), s AS (SELECT extract(epoch FROM first_contact_at - at) AS secs FROM o WHERE first_contact_at IS NOT NULL)
       SELECT (SELECT count(*) FROM o)::int AS total, (SELECT count(*) FROM s)::int AS called,
         (SELECT count(*) FROM s WHERE secs <= $3)::int AS fast,
         (SELECT avg(secs) FROM s)::float AS avg,
         (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY secs) FROM s)::float AS median`,
      [day, OPT_IN_SOURCES as unknown as string[], SPEED_TO_LEAD_SECONDS]
    ),
    query<{ calls: number; people: number; answered: number }>(
      `SELECT count(*)::int AS calls,
         count(DISTINCT coalesce(l.phone_e164, e.lead_id::text))::int AS people,
         count(DISTINCT coalesce(l.phone_e164, e.lead_id::text)) FILTER (WHERE ${PERSON_ANSWERED})::int AS answered
       FROM crm_events e LEFT JOIN crm_leads l ON l.id = e.lead_id
       WHERE e.type = 'call' AND e.actor_id IS NOT NULL AND ${inDay("e.created_at")}`,
      [day]
    ),
    query<{ plan: string | null; n: number; amount: number; by: string | null }>(
      `SELECT close_plan AS plan, count(*)::int AS n, coalesce(sum(close_amount), 0)::int AS amount,
         string_agg(DISTINCT coalesce(closed_by_name, 'Owner'), ', ') AS by
       FROM crm_leads WHERE status = 'closed' AND ${inDay("closed_at")}
       GROUP BY close_plan ORDER BY count(*) DESC`,
      [day]
    ),
    query<{ high: boolean; n: number; cash: string; price: string }>(
      `SELECT cust_status = 'high_closed' AS high, count(*)::int AS n,
         coalesce(sum(cust_cash_collected), 0) AS cash, coalesce(sum(cust_close_price), 0) AS price
       FROM crm_leads WHERE cust_status IN ('mid_closed', 'high_closed') AND ${inDay("cust_closed_at")}
       GROUP BY 1`,
      [day]
    ),
    query<{ kind: string; n: number }>(
      `SELECT CASE WHEN type = 'customer' THEN data->>'to' ELSE 'appointment' END AS kind, count(DISTINCT lead_id)::int AS n
       FROM crm_events
       WHERE ${inDay("created_at")} AND (
         (type = 'customer' AND data->>'to' IN ('mid_call', 'high_call'))
         OR (type = 'status' AND data->>'to' = 'appointment'))
       GROUP BY 1`,
      [day]
    ),
    query<{ n: number }>(
      `SELECT count(*)::int AS n FROM crm_leads
       WHERE cust_status IN ('mid_call', 'high_call')
         AND cust_call_at >= ($1::date + 1)::timestamp AT TIME ZONE '${TZ}'
         AND cust_call_at < ($1::date + 2)::timestamp AT TIME ZONE '${TZ}'`,
      [day]
    ),
    kpiReport(null),
  ]);

  const organic = optins.find((o) => o.source === "free_course_application")?.n ?? 0;
  const ads = optins.find((o) => o.source === "ad_free_course_application")?.n ?? 0;
  const sp = speed[0];
  const c = calls[0];
  const b44Count = base44.reduce((n, r) => n + r.n, 0);
  const b44Cash = base44.reduce((n, r) => n + r.amount, 0);
  const mid = ticket.find((t) => !t.high);
  const high = ticket.find((t) => t.high);
  const ticketCash = Number(mid?.cash ?? 0) + Number(high?.cash ?? 0);
  const bookedN = (k: string) => booked.find((r) => r.kind === k)?.n ?? 0;
  const goal = day >= KPI.dialsFrom ? KPI.dialsPerDay : KPI.oldDialsPerDay;
  const isToday = day === etDay();
  const dateText = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(
    new Date(`${day}T12:00:00Z`)
  );

  const lines = [
    `📊 **Daily recap: ${dateText}**`,
    "",
    `**💵 Cash collected: ${money(b44Cash + ticketCash)}**`,
    `• Base44 closes: ${b44Count}${b44Count ? ` (${money(b44Cash)})` : ""}${
      b44Count ? `: ${base44.map((r) => `${r.n} ${planLabel(r.plan as never)}`).join(", ")}` : ""
    }`,
    `• Mid-ticket: ${mid?.n ?? 0} close${(mid?.n ?? 0) === 1 ? "" : "s"}${mid ? `, ${money(Number(mid.cash))} collected of ${money(Number(mid.price))}` : ""}`,
    `• High-ticket: ${high?.n ?? 0} close${(high?.n ?? 0) === 1 ? "" : "s"}${high ? `, ${money(Number(high.cash))} collected of ${money(Number(high.price))}` : ""}`,
    "",
    `**🌱 Opt-ins: ${organic + ads}** (organic ${organic} · ads ${ads})`,
    sp && sp.total
      ? `• Called: ${sp.called} of ${sp.total} · within 5 min: ${sp.fast}${
          sp.median != null ? ` · median wait ${mins(sp.median)}` : ""
        }${sp.total - sp.called ? ` · ⚠️ ${sp.total - sp.called} never called` : ""}`
      : "• No opt-ins today",
    "",
    `**📞 Calls: ${c?.calls ?? 0}** to ${c?.people ?? 0} people · ${c?.answered ?? 0} picked up`,
    `• Booked: ${bookedN("appointment")} callbacks/appointments · ${bookedN("mid_call")} mid-ticket + ${bookedN("high_call")} high-ticket strategy calls`,
    `• Strategy calls tomorrow: ${upcoming[0]?.n ?? 0}`,
    "",
    `**🎯 Team (${goal} dials goal)**`,
    ...(kpi.people.length
      ? kpi.people.map((p) => {
          const dials = isToday ? p.dialsToday : p.weekDays.find((d) => d.date === day)?.dials ?? 0;
          const talk = isToday ? p.talkToday : 0;
          return `• ${p.name}: ${dials} dials ${dials >= goal ? "✅" : "❌"}${isToday ? ` · ${mins(talk)} talk time ${talk >= KPI.talkMinutesPerDay * 60 ? "✅" : "❌"}` : ""} · ${p.activeStrikes} strike${p.activeStrikes === 1 ? "" : "s"}`;
        })
      : ["• No active closers"]),
  ];
  let text = lines.join("\n");
  if (text.length > 1950) text = `${text.slice(0, 1940)}\n…`;
  return text;
}
