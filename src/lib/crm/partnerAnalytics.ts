import "server-only";

import { query } from "./db";
import { PLAN_KEYS, PLAN_LABEL, partnerTotals, type PlanKey } from "./partners";

// Owner-only money view of the Mad Media partners (owner, Nov 29 2026): what
// each one brought in, what they're owed for it and what the owner keeps.
// Never show any of this in /partner: partners only see their own commission.
//
// revenue = what AffiliateConsulting pays the owner for the sale
// pay     = the partner's commission (earned, paid out yet or not)
// profit  = revenue − pay
// A reversal takes back its revenue. Past the partner's 14-day window they
// keep their commission, so that sale then costs the owner.

const TZ = "America/New_York";

// What one event (alias e) adds to the owner's revenue.
export const PARTNER_REVENUE = `(CASE e.kind WHEN 'purchase' THEN abs(e.payout)
  WHEN 'reversal' THEN -coalesce(nullif(abs(e.payout), 0),
    (SELECT abs(o.payout) FROM crm_partner_events o
     WHERE o.kind = 'purchase' AND o.order_ref = e.order_ref AND e.order_ref <> '' LIMIT 1), 0)
  ELSE 0 END)`;
export const PARTNER_EVENT = `e.partner_id IS NOT NULL AND coalesce((e.raw->>'test')::boolean, false) = false`;

export type PartnerMoney = { id: string; name: string; sales: number; reversals: number; revenue: number; pay: number; profit: number };

const round = (n: number) => Math.round(n * 100) / 100;

// Every partner's money in a time frame, for the owner's Analytics tab.
export async function partnerMoney(from: string | null, to: string | null): Promise<PartnerMoney[]> {
  const rows = await query<{ id: string; name: string; sales: number; reversals: number; revenue: string; pay: string }>(
    `SELECT e.partner_id::text AS id, max(p.name) AS name,
       count(*) FILTER (WHERE e.kind = 'purchase')::int AS sales,
       count(*) FILTER (WHERE e.kind = 'reversal')::int AS reversals,
       coalesce(sum(${PARTNER_REVENUE}), 0) AS revenue, coalesce(sum(e.commission), 0) AS pay
     FROM crm_partner_events e JOIN crm_partners p ON p.id = e.partner_id
     WHERE ${PARTNER_EVENT} AND e.kind IN ('purchase', 'reversal')
       AND ($1::timestamptz IS NULL OR e.occurred_at >= $1::timestamptz)
       AND ($2::timestamptz IS NULL OR e.occurred_at < $2::timestamptz)
     GROUP BY e.partner_id`,
    [from, to]
  );
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      sales: r.sales,
      reversals: r.reversals,
      revenue: round(Number(r.revenue)),
      pay: round(Number(r.pay)),
      profit: round(Number(r.revenue) - Number(r.pay)),
    }))
    .sort((a, b) => b.profit - a.profit);
}

type Line = { signups: number; sales: number; reversals: number; revenue: number; pay: number; profit: number };

export type PartnerAnalytics = {
  name: string;
  totals: Line & { conversion: number | null; avgProfit: number | null; yearlyShare: number | null };
  allTime: { earned: number; paid: number; owed: number };
  plans: (Line & { label: string })[];
  countries: (Line & { label: string })[];
  days: (Line & { date: string })[];
  hours: { hour: number; sales: number }[];
  sales: { id: string; kind: string; plan: string; country: string; order: string; revenue: number; pay: number; profit: number; at: string }[];
};

export async function partnerAnalytics(id: string, from: string | null, to: string): Promise<PartnerAnalytics | null> {
  const [partner] = await query<{ name: string }>(`SELECT name FROM crm_partners WHERE id::text = $1`, [id]);
  if (!partner) return null;
  const rows = (
    await query<{ id: string | number; kind: string; plan_key: string; country: string; order_ref: string; revenue: string; pay: string; at: string | Date; d: string; h: number }>(
      `SELECT e.id, e.kind, e.plan_key, e.country, e.order_ref, ${PARTNER_REVENUE} AS revenue, e.commission AS pay,
         e.occurred_at AS at, to_char(e.occurred_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS d,
         extract(hour FROM e.occurred_at AT TIME ZONE '${TZ}')::int AS h
       FROM crm_partner_events e
       WHERE ${PARTNER_EVENT} AND e.partner_id::text = $1 AND e.kind IN ('signup', 'purchase', 'reversal')
         AND ($2::timestamptz IS NULL OR e.occurred_at >= $2::timestamptz) AND e.occurred_at < $3::timestamptz
       ORDER BY e.occurred_at DESC`,
      [id, from, to]
    )
  ).map((r) => ({ ...r, revenue: Number(r.revenue), pay: Number(r.pay) }));

  const line = (list: typeof rows): Line => {
    const revenue = round(list.reduce((n, r) => n + r.revenue, 0));
    const pay = round(list.reduce((n, r) => n + r.pay, 0));
    const count = (kind: string) => list.filter((r) => r.kind === kind).length;
    return { signups: count("signup"), sales: count("purchase"), reversals: count("reversal"), revenue, pay, profit: round(revenue - pay) };
  };
  const money = rows.filter((r) => r.kind !== "signup");
  const planLabel = (k: string) => PLAN_LABEL[k as PlanKey]?.join(" ") ?? "Unknown plan";
  const group = (list: typeof rows, key: (r: (typeof rows)[number]) => string) =>
    [...new Set(list.map(key))].map((label) => ({ label, ...line(list.filter((r) => key(r) === label)) }));
  const t = line(rows);
  const yearly = rows.filter((r) => r.kind === "purchase" && r.plan_key.endsWith("yearly")).length;
  const { earned, paid, owed } = await partnerTotals(id);
  const planOrder = PLAN_KEYS.map((k) => planLabel(k));

  return {
    name: partner.name,
    totals: {
      ...t,
      conversion: t.signups > 0 ? t.sales / t.signups : null,
      avgProfit: t.sales > 0 ? round(t.profit / t.sales) : null,
      yearlyShare: t.sales > 0 ? yearly / t.sales : null,
    },
    allTime: { earned, paid, owed },
    plans: group(money, (r) => planLabel(r.plan_key)).sort((a, b) => planOrder.indexOf(a.label) - planOrder.indexOf(b.label)),
    countries: group(rows, (r) => r.country || "Unknown").sort((a, b) => b.revenue - a.revenue),
    days: [...new Set(rows.map((r) => r.d))].map((date) => ({ date, ...line(rows.filter((r) => r.d === date)) })),
    hours: Array.from({ length: 24 }, (_, hour) => ({ hour, sales: rows.filter((r) => r.kind === "purchase" && r.h === hour).length })),
    sales: money.slice(0, 200).map((r) => ({
      id: String(r.id),
      kind: r.kind,
      plan: planLabel(r.plan_key),
      country: r.country || "Unknown",
      order: r.order_ref,
      revenue: r.revenue,
      pay: r.pay,
      profit: round(r.revenue - r.pay),
      at: new Date(r.at).toISOString(),
    })),
  };
}
