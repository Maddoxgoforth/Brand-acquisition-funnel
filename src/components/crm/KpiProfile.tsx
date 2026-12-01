"use client";

import { useEffect, useState } from "react";

import { formatDuration } from "@/lib/crm/constants";
import type { KpiProfile as Profile } from "@/lib/crm/kpiProfile";
import { crmFetch } from "./api";
import { RangePicker, StatCard, frameOf, frameWindow, percent, rangeText } from "./statsUi";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
const dateLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const etTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  });
const th = "px-4 py-3 text-right font-bold";
const td = "px-4 py-3 text-right tabular-nums";
const box = "rounded-2xl border border-border bg-background";

function Bars({ title, note, rows }: { title: string; note?: string; rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className={`${box} p-5`}>
      <p className="font-extrabold">{title}</p>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      <div className="mt-3 space-y-2">
        {rows.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : null}
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[11rem_1fr_2.5rem] items-center gap-2 text-sm">
            <span className="truncate" title={r.label}>{r.label}</span>
            <div className="h-3 overflow-hidden rounded-full bg-background-elevated">
              <div className="h-full rounded-full bg-accent" style={{ width: `${(r.n / max) * 100}%` }} />
            </div>
            <span className="text-right font-bold tabular-nums">{r.n}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// One person's KPI analytics: opened by clicking their name on the KPIs tab.
export default function KpiProfile({
  userId,
  onBack,
  onError,
}: {
  userId: string;
  onBack: () => void;
  onError: (e: unknown) => void;
}) {
  const [frame, setFrame] = useState(() => frameOf("7d"));
  const [data, setData] = useState<Profile | null>(null);

  useEffect(() => {
    let cancelled = false;
    const { from, to } = frameWindow(frame);
    const q = new URLSearchParams();
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    crmFetch<Profile>(`/api/crm/kpis/${userId}?${q}`)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && onError(e));
    return () => {
      cancelled = true;
    };
  }, [userId, frame, onError]);

  const t = data?.totals;
  const share = (n: number, of: number) => percent(of > 0 ? n / of : null);
  const maxHour = Math.max(1, ...(data?.hours.map((h) => h.calls) ?? []));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <button type="button" className="text-sm font-bold text-accent hover:underline" onClick={onBack}>
          ← All KPIs
        </button>
        <h1 className="mt-2 text-2xl font-extrabold">{data?.name ?? "Loading…"}</h1>
        <p className="text-sm text-muted">{`KPI analytics, ${rangeText(frame)}. Times are Eastern. Call lengths come from recordings, which started Nov 23. Voicemail is told apart by call length and where the lead was moved, so it can be off on a call or two.`}</p>
      </div>
      <RangePicker frame={frame} onChange={setFrame} />

      {data && t ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard highlight label="People dialed" value={String(t.people)} detail={`${t.calls} calls · ${t.counted} people count for the KPI`} />
            <StatCard label="Answered" value={String(t.connected)} detail={`${share(t.connected, t.people)} of people dialed picked up (voicemail not counted)`} />
            <StatCard label="Conversations" value={String(t.conversations)} detail={`People really talked to, no voicemail or AI screeners · ${share(t.conversations, t.people)} of people dialed`} />
            <StatCard highlight label="Talk time" value={clock(t.talkSeconds)} detail={`Real conversations only, no voicemail or AI screeners · ${clock(t.recordedSeconds)} on all answered calls`} />
            <StatCard label="Avg conversation" value={t.avgConversation === null ? "–" : clock(t.avgConversation)} detail="Average 30+ second call" />
            <StatCard label="Longest call" value={t.longest ? clock(t.longest) : "–"} detail="Minutes:seconds" />
            <StatCard label="Booked / closed" value={`${t.booked} / ${t.closes}`} detail={`${share(t.closes, t.conversations)} closes per conversation`} />
            <StatCard
              label="First to call"
              value={String(t.firstCalls)}
              detail={t.medianSpeedSeconds === null ? "New opt-ins they called first" : `New opt-ins they called first · median ${formatDuration(t.medianSpeedSeconds)} after opt-in`}
            />
          </div>

          <section>
            <h2 className="text-lg font-extrabold">Where their leads came from</h2>
            <div className={`mt-3 overflow-x-auto ${box}`}>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-widest text-muted">
                  <tr>
                    <th className="px-4 py-3 font-bold">Lead list</th>
                    {["People", "Share", "Calls", "Answered", "Convos", "Talk time", "Booked", "Closed"].map((h) => (
                      <th key={h} className={th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.bySource.map((s) => (
                    <tr key={s.source} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 font-semibold">{s.label}</td>
                      <td className={td}>{s.people}</td>
                      <td className={td}>{share(s.people, data.bySource.reduce((n, x) => n + x.people, 0))}</td>
                      <td className={td}>{s.calls}</td>
                      <td className={td}>{s.connected}</td>
                      <td className={td}>{s.conversations}</td>
                      <td className={td}>{clock(s.talkSeconds)}</td>
                      <td className={td}>{s.booked}</td>
                      <td className={td}>{s.closes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <Bars title="How long calls lasted" rows={data.lengths.map((l) => ({ label: l.label, n: l.calls }))} />
            <Bars title="Who they dialed" note="The column each person was in when dialed" rows={data.stages.map((s) => ({ label: s.label, n: s.people }))} />
            <Bars title="Where they moved leads" rows={data.outcomes.map((o) => ({ label: o.label, n: o.leads }))} />
            <Bars title="Calls that didn't count" note="From Nov 30 on" rows={data.notCounted.map((o) => ({ label: o.label, n: o.calls }))} />
          </div>

          {data.bursts.length ? (
            <div className="rounded-2xl border border-danger/40 bg-danger/5 p-5 text-sm">
              <p className="font-bold text-danger">🚩 Quick dialing: 5+ different people within a minute (only you see this)</p>
              {data.bursts.map((b) => (
                <p key={b.start}>{`${etTime(b.start)}: ${b.people} people in ${clock((Date.parse(b.end) - Date.parse(b.start)) / 1000)}, ${b.connected} answered`}</p>
              ))}
            </div>
          ) : null}

          <section className={`${box} p-5`}>
            <p className="font-extrabold">When they call (Eastern)</p>
            <div className="mt-3 flex h-36 items-end gap-1">
              {data.hours.map((h) => (
                <div
                  key={h.hour}
                  title={`${hourLabel(h.hour)}m: ${h.calls} calls, ${h.connected} answered`}
                  className="flex h-full flex-1 flex-col justify-end text-center text-[10px] text-muted"
                >
                  <span>{h.calls || ""}</span>
                  <div className="rounded-t bg-accent" style={{ height: `${(h.calls / maxHour) * 75}%` }} />
                  <span>{hourLabel(h.hour)}</span>
                </div>
              ))}
            </div>
          </section>

          <section>
            <h2 className="text-lg font-extrabold">Day by day</h2>
            <div className={`mt-3 max-h-96 overflow-auto ${box}`}>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-widest text-muted">
                  <tr>
                    <th className="px-4 py-3 font-bold">Day</th>
                    {["Calls", "People", "Count", "Answered", "Convos", "Talk time"].map((h) => (
                      <th key={h} className={th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.date} className="border-b border-border last:border-0">
                      <td className="px-4 py-3 font-semibold">{dateLabel(d.date)}</td>
                      <td className={td}>{d.calls}</td>
                      <td className={td}>{d.people}</td>
                      <td className={td}>{d.counted}</td>
                      <td className={td}>{d.connected}</td>
                      <td className={td}>{d.conversations}</td>
                      <td className={td}>{clock(d.talkSeconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-lg font-extrabold">Every call</h2>
            <p className="text-sm text-muted">The latest 200 in this time frame, newest first.</p>
            <div className={`mt-3 max-h-[32rem] overflow-auto ${box}`}>
              {data.calls.length === 0 ? <p className="p-5 text-sm text-muted">No calls in this time frame.</p> : null}
              {data.calls.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 text-sm last:border-0">
                  <span className="w-40 text-muted">{etTime(c.at)}</span>
                  <span className="w-40 truncate font-semibold">{c.name}</span>
                  <span className="w-28 text-muted">{c.list}</span>
                  <span className="w-44 tabular-nums">
                    {c.seconds === null ? "No answer" : c.person ? clock(c.seconds) : `Voicemail ${clock(c.seconds)}`}
                    {c.ring === null ? "" : ` · rang ${c.ring}s`}
                  </span>
                  {c.counts ? null : (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">Doesn&apos;t count</span>
                  )}
                  {c.recording ? (
                    <audio className="ml-auto h-8 w-64" controls preload="none" src={`/api/crm/leads/${c.leadId}/calls/${c.id}/recording`} />
                  ) : null}
                </div>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
