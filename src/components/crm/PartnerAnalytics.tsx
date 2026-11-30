"use client";

import { useEffect, useState } from "react";

import type { PartnerAnalytics as Data } from "@/lib/crm/partnerAnalytics";
import { crmFetch } from "./api";
import { RangePicker, StatCard, frameOf, frameWindow, percent, rangeText } from "./statsUi";

const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const dateLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const etTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
const box = "rounded-2xl border border-border bg-background";
const th = "px-4 py-3 text-right font-bold";
const td = "px-4 py-3 text-right tabular-nums";

type Row = { key: string; label: string; signups?: number; sales: number; reversals: number; revenue: number; pay: number; profit: number };

function MoneyTable({ title, first, rows, partner, signups }: { title: string; first: string; rows: Row[]; partner: string; signups?: boolean }) {
  const revenue = rows.reduce((n, r) => n + r.revenue, 0);
  return (
    <section>
      <h2 className="text-lg font-extrabold">{title}</h2>
      <div className={`mt-3 max-h-96 overflow-auto ${box}`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-widest text-muted">
            <tr>
              <th className="px-4 py-3 font-bold">{first}</th>
              {signups ? <th className={th}>Sign-ups</th> : null}
              <th className={th}>Sales</th>
              <th className={th}>Reversed</th>
              <th className={th}>% of revenue</th>
              <th className={th}>Revenue</th>
              <th className={th}>{`${partner} made`}</th>
              <th className={th}>Your profit</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-4 text-muted">Nothing in this time frame yet.</td>
              </tr>
            ) : null}
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-border last:border-0">
                <td className="px-4 py-3 font-semibold">{r.label}</td>
                {signups ? <td className={td}>{r.signups}</td> : null}
                <td className={td}>{r.sales}</td>
                <td className={td}>{r.reversals}</td>
                <td className={td}>{percent(revenue > 0 ? r.revenue / revenue : null)}</td>
                <td className={td}>{money(r.revenue)}</td>
                <td className={`${td} text-muted`}>{money(r.pay)}</td>
                <td className={`${td} font-extrabold text-emerald-700`}>{money(r.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// The owner's analytics for one partner: opened from their card.
export default function PartnerAnalytics({ id, onBack, onError }: { id: string; onBack: () => void; onError: (e: unknown) => void }) {
  const [frame, setFrame] = useState(() => frameOf("30d"));
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let cancelled = false;
    const { from, to } = frameWindow(frame);
    const q = new URLSearchParams();
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    crmFetch<Data>(`/api/crm/partners/${id}/analytics?${q}`)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [id, frame, onError]);

  const t = data?.totals;
  const first = data?.name.split(" ")[0] ?? "Partner";
  const days = data ? [...data.days].reverse() : [];
  const maxDay = Math.max(1, ...days.map((d) => d.revenue));
  const maxHour = Math.max(1, ...(data?.hours.map((h) => h.sales) ?? []));

  return (
    <div className="space-y-6">
      <div>
        <button type="button" className="text-sm font-bold text-accent hover:underline" onClick={onBack}>
          ← All partners
        </button>
        <h2 className="mt-2 text-2xl font-extrabold">{data?.name ?? "Loading…"}</h2>
        <p className="text-sm text-muted">{`Partner analytics, ${rangeText(frame)}. Only you can see this. Times are Eastern and follow when AffiliateConsulting reported the sale, usually a few hours after it happened.`}</p>
      </div>
      <RangePicker frame={frame} onChange={setFrame} />

      {data && t ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Revenue from their sales" value={money(t.revenue)} detail="What AffiliateConsulting pays you" />
            <StatCard label={`${first} made`} value={money(t.pay)} detail="Their commission, paid out yet or not" />
            <StatCard highlight label="Your profit" value={money(t.profit)} detail={`You keep ${percent(t.revenue > 0 ? t.profit / t.revenue : null)} after paying them`} />
            <StatCard label="Profit per sale" value={t.avgProfit === null ? "–" : money(t.avgProfit)} detail={`Across ${t.sales} sale${t.sales === 1 ? "" : "s"}`} />
            <StatCard label="Sign-ups" value={String(t.signups)} detail="Base44 accounts made with their link" />
            <StatCard label="Sales" value={String(t.sales)} detail={`${t.reversals} reversed · ${percent(t.conversion)} of sign-ups`} />
            <StatCard label="Yearly plans" value={percent(t.yearlyShare)} detail="Share of sales on a yearly plan" />
            <StatCard label={`Owed to ${first} now`} value={money(data.allTime.owed)} detail={`All time: ${money(data.allTime.earned)} earned, ${money(data.allTime.paid)} paid`} />
          </div>

          <MoneyTable title="Plans sold" first="Plan" partner={first} rows={data.plans.map((p) => ({ ...p, key: p.label }))} />

          <section className={`${box} p-5`}>
            <p className="font-extrabold">Revenue by day</p>
            <p className="text-xs text-muted">{`Green is your profit, gray is what ${first} made. Hover a bar for the numbers.`}</p>
            <div className="mt-3 flex h-48 items-end gap-1 overflow-x-auto">
              {days.map((d) => (
                <div
                  key={d.date}
                  title={`${dateLabel(d.date)}: ${d.sales} sales, ${money(d.revenue)} revenue, ${money(d.pay)} to ${first}, ${money(d.profit)} profit`}
                  className="flex h-full min-w-10 max-w-24 flex-1 flex-col justify-end text-center text-[10px] text-muted"
                >
                  <span>{d.revenue ? money(d.revenue) : ""}</span>
                  <div className="rounded-t bg-slate-300" style={{ height: `${Math.max(0, (d.pay / maxDay) * 75)}%` }} />
                  <div className="bg-emerald-500" style={{ height: `${Math.max(0, (d.profit / maxDay) * 75)}%` }} />
                  <span>{dateLabel(d.date)}</span>
                </div>
              ))}
            </div>
          </section>

          <MoneyTable title="Where buyers are" first="Country" partner={first} signups rows={data.countries.map((c) => ({ ...c, key: c.label }))} />
          <MoneyTable title="Day by day" first="Day" partner={first} signups rows={data.days.map((d) => ({ ...d, key: d.date, label: dateLabel(d.date) }))} />

          <section className={`${box} p-5`}>
            <p className="font-extrabold">Sales by hour reported (Eastern)</p>
            <div className="mt-3 flex h-32 items-end gap-1">
              {data.hours.map((h) => (
                <div key={h.hour} title={`${hourLabel(h.hour)}m: ${h.sales} sales`} className="flex h-full flex-1 flex-col justify-end text-center text-[10px] text-muted">
                  <span>{h.sales || ""}</span>
                  <div className="rounded-t bg-accent" style={{ height: `${(h.sales / maxHour) * 70}%` }} />
                  <span>{hourLabel(h.hour)}</span>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-lg font-extrabold">Every sale</h2>
            <div className={`mt-3 max-h-[32rem] overflow-auto ${box}`}>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-widest text-muted">
                  <tr>
                    {["When", "Plan", "Country", "Order"].map((h) => (
                      <th key={h} className="px-4 py-3 font-bold">{h}</th>
                    ))}
                    {["Revenue", `${first} made`, "Your profit"].map((h) => (
                      <th key={h} className={th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.sales.map((s) => (
                    <tr key={s.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 text-muted">{etTime(s.at)}</td>
                      <td className="px-4 py-3 font-semibold">{s.kind === "reversal" ? `↩ ${s.plan} (reversed)` : s.plan}</td>
                      <td className="px-4 py-3">{s.country}</td>
                      <td className="px-4 py-3 font-mono text-xs text-muted">{s.order}</td>
                      <td className={td}>{money(s.revenue)}</td>
                      <td className={`${td} text-muted`}>{money(s.pay)}</td>
                      <td className={`${td} font-extrabold text-emerald-700`}>{money(s.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
