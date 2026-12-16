"use client";

import { useEffect, useState } from "react";

import type { LiveCall } from "@/lib/crm/constants";
import { crmFetch } from "./api";

type Row = { leadId: string; leadName: string; call: LiveCall };

function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

// Dashboard box (owner, Dec 16 2026): everyone on the phone right now, e.g.
// "Mahamed on a call with John Smith · 3:12", with the same running timer as
// the badge on lead cards. Checks every 5 seconds; everyone can see it.
export default function LiveCallsNow({ me }: { me: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stopped = false;
    const load = () =>
      crmFetch<{ calls: Row[] }>("/api/crm/live-calls")
        .then((data) => !stopped && setRows(data.calls))
        .catch(() => {});
    load();
    const poll = setInterval(load, 5000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stopped = true;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  if (!rows) return null;
  return (
    <section className="rounded-2xl border border-border bg-background-elevated p-4">
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${rows.some((r) => r.call.state === "live") ? "animate-pulse bg-red-600" : "bg-slate-300"}`} />
        <h2 className="font-extrabold">On calls now</h2>
      </div>
      {rows.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {rows.map((r) => {
            const who = r.call.byId === me ? "You" : r.call.byName;
            const live = r.call.state === "live";
            return (
              <p
                key={r.leadId}
                className={`rounded-lg px-3 py-2 text-sm font-extrabold tabular-nums ${
                  live ? "bg-red-600 text-white" : "bg-sky-100 text-sky-800"
                }`}
              >
                {live
                  ? `🔴 ${who} on a call with ${r.leadName} · ${clock((now - new Date(r.call.since).getTime()) / 1000)}`
                  : `📞 ${who} ${who === "You" ? "are" : "is"} calling ${r.leadName}…`}
              </p>
            );
          })}
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted">Nobody&apos;s on a call right now.</p>
      )}
    </section>
  );
}
