"use client";

import { useEffect, useState } from "react";

import type { LiveCall } from "@/lib/crm/constants";
import { crmFetch } from "./api";

type Row = { leadId: string; leadName: string; call: LiveCall; room: string | null };
type Mode = "listen" | "whisper" | "join";

function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

// Dashboard box (owner, Dec 16 2026): everyone on the phone right now, e.g.
// "Mahamed on a call with John Smith · 3:12", with the same running timer as
// the badge on lead cards. Checks every 5 seconds; everyone can see it.
// Listen-in: when the owner's switch is on, calls run in a room and anyone
// can 🎧 Listen (muted); only the owner can 🗣️ Whisper (closer hears) or
// 📞 Join (everyone hears). The voice route enforces the owner-only modes.
export default function LiveCallsNow({
  me,
  onListen,
  isOwner,
}: {
  me: string;
  onListen?: (room: string, mode: Mode, label: string) => void;
  isOwner: boolean;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [listenIn, setListenIn] = useState<boolean | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stopped = false;
    const load = () =>
      crmFetch<{ calls: Row[] }>("/api/crm/live-calls")
        .then((data) => !stopped && setRows(data.calls))
        .catch(() => {});
    load();
    crmFetch<{ listenIn: boolean }>("/api/crm/settings")
      .then((d) => !stopped && setListenIn(d.listenIn))
      .catch(() => {});
    const poll = setInterval(load, 5000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stopped = true;
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  async function toggleListenIn() {
    const on = !listenIn;
    if (
      on &&
      !window.confirm(
        "Turn on listen-in?\n\nNew calls will run through a Twilio room so the team can listen (and you can whisper or join). Calls already going aren't affected. Test with a call to your own phone first. You can turn it off any time and calls go back to connecting directly."
      )
    ) {
      return;
    }
    try {
      const d = await crmFetch<{ listenIn: boolean }>("/api/crm/settings", { method: "POST", body: { listenIn: on } });
      setListenIn(d.listenIn);
    } catch {
      // Leave the switch as it was.
    }
  }

  if (!rows) return null;
  const btn = "rounded-md bg-white/90 px-2 py-0.5 text-xs font-extrabold text-red-700 hover:bg-white disabled:opacity-50";
  return (
    <section className="rounded-2xl border border-border bg-background-elevated p-4">
      <div className="flex items-center gap-2">
        <span className={`h-2.5 w-2.5 rounded-full ${rows.some((r) => r.call.state === "live") ? "animate-pulse bg-red-600" : "bg-slate-300"}`} />
        <h2 className="font-extrabold">On calls now</h2>
        {isOwner && listenIn !== null ? (
          <button
            type="button"
            onClick={toggleListenIn}
            title="When on, new calls run in a room so the team can listen in. Only you can whisper or join."
            className={`ml-auto rounded-full border px-3 py-1 text-xs font-bold ${
              listenIn ? "border-emerald-600 bg-emerald-600 text-white" : "border-border hover:border-accent"
            }`}
          >
            🎧 Listen-in: {listenIn ? "On" : "Off"}
          </button>
        ) : null}
      </div>
      {rows.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {rows.map((r) => {
            const who = r.call.byId === me ? "You" : r.call.byName;
            const live = r.call.state === "live";
            const label = `${r.call.byName} ↔ ${r.leadName}`;
            const canJoin = Boolean(onListen && r.room && r.call.byId !== me);
            return (
              <div
                key={r.leadId}
                className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm font-extrabold tabular-nums ${
                  live ? "bg-red-600 text-white" : "bg-sky-100 text-sky-800"
                }`}
              >
                <span>
                  {live
                    ? `🔴 ${who} on a call with ${r.leadName} · ${clock((now - new Date(r.call.since).getTime()) / 1000)}`
                    : `📞 ${who} ${who === "You" ? "are" : "is"} calling ${r.leadName}…`}
                </span>
                {canJoin ? (
                  <>
                    <button type="button" className={btn} onClick={() => onListen!(r.room!, "listen", label)}>
                      🎧 Listen
                    </button>
                    {isOwner ? (
                      <>
                        <button type="button" className={btn} onClick={() => onListen!(r.room!, "whisper", label)} title="Only the closer hears you">
                          🗣️ Whisper
                        </button>
                        <button type="button" className={btn} onClick={() => onListen!(r.room!, "join", label)} title="Everyone on the call hears you">
                          📞 Join
                        </button>
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted">Nobody&apos;s on a call right now.</p>
      )}
      {listenIn && !onListen && rows.some((r) => r.room) ? (
        <p className="mt-2 text-xs text-muted">Hang up your own call to listen in on others.</p>
      ) : null}
    </section>
  );
}
