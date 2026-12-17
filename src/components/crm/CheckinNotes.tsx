"use client";

import { useState } from "react";

import { CHECKIN_NOTE_FIELDS, type Lead } from "@/lib/crm/constants";
import { crmFetch, timeAgo } from "./api";

// Check-in notes on a customer's lead card (owner, Nov 24 2026): the answers
// from the 7-day check-in call, so whoever runs the Google Meet strategy call
// walks in knowing the customer's situation. Each field saves when you leave it.
// AI (owner, Dec 16 2026), all from the customer's recorded calls:
//  - 🤖 AI notes: an overview box on top answering every question plus extra
//    details worth knowing; the closer's own notes below are untouched.
//  - ✨ on a question fills just that one (replacing what's there).
//  - "Fill empty ones with AI" fills only the blank questions.
// Empty notes also fill themselves after a reviewed check-in call.
export default function CheckinNotes({
  lead,
  onSaved,
  onError,
}: {
  lead: Lead;
  onSaved: (lead: Lead) => void;
  onError: (e: unknown) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(lead.customerNotes);
  const [saving, setSaving] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [showOverview, setShowOverview] = useState(true);
  const filled = CHECKIN_NOTE_FIELDS.filter((f) => (lead.customerNotes[f.id] ?? "").trim()).length;
  const overview = lead.customerAiOverview;

  async function save(id: string) {
    const value = values[id] ?? "";
    if (value.trim() === (lead.customerNotes[id] ?? "")) return;
    setSaving(id);
    try {
      const data = await crmFetch<{ lead: Lead }>("/api/crm/customers", {
        method: "POST",
        body: { id: lead.id, notes: { [id]: value } },
      });
      onSaved(data.lead);
    } catch (e) {
      onError(e);
    } finally {
      setSaving(null);
    }
  }

  // "overview" | "all" | a question id.
  async function ai(what: string) {
    setAiBusy(what);
    setAiError(null);
    try {
      const data = await crmFetch<{ lead: Lead }>("/api/crm/customers", {
        method: "POST",
        body: { id: lead.id, ai: what },
      });
      // Show the AI's answers in the boxes right away (the rest keep what was typed).
      setValues((v) => {
        const next = { ...v };
        for (const f of CHECKIN_NOTE_FIELDS) {
          const server = data.lead.customerNotes[f.id] ?? "";
          if (what === f.id || (what === "all" && !(v[f.id] ?? "").trim())) next[f.id] = server;
        }
        return next;
      });
      onSaved(data.lead);
      if (what === "overview") setShowOverview(true);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "AI couldn't do that.");
    } finally {
      setAiBusy(null);
    }
  }

  const aiButton = "rounded-full border border-accent/40 bg-background px-3 py-1 text-xs font-bold text-accent hover:border-accent disabled:opacity-50";
  return (
    <section className="rounded-2xl border border-accent/30 bg-accent/5 p-4">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-bold uppercase tracking-widest text-accent">📝 Check-in notes</h3>
        <span className="ml-auto text-xs text-muted">
          {filled}/{CHECKIN_NOTE_FIELDS.length} filled{saving ? " · saving…" : ""}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted">
        Fill these in on the 7-day check-in call. Read them before the Google Meet strategy call.
      </p>

      {/* 🤖 AI notes overview */}
      <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-violet-900">🤖 AI notes</span>
          {overview ? <span className="text-xs text-violet-700">from their calls · {timeAgo(overview.at)}</span> : null}
          <button type="button" disabled={aiBusy !== null} onClick={() => ai("overview")} className={`ml-auto ${aiButton}`}>
            {aiBusy === "overview" ? "Writing… (up to a minute)" : overview ? "↻ Redo AI notes" : "🤖 AI notes"}
          </button>
          {overview ? (
            <button type="button" onClick={() => setShowOverview((v) => !v)} className="text-xs font-bold text-violet-700 hover:underline">
              {showOverview ? "Hide" : "Show"}
            </button>
          ) : null}
        </div>
        {!overview ? (
          <p className="mt-1 text-xs text-violet-800">
            Answers every question below plus any extra details worth knowing, from their recorded calls.
          </p>
        ) : showOverview ? (
          <div className="mt-2 space-y-2">
            {overview.summary ? <p className="font-semibold text-violet-950">{overview.summary}</p> : null}
            <dl className="space-y-1">
              {CHECKIN_NOTE_FIELDS.map((f) =>
                (overview.answers[f.id] ?? "").trim() ? (
                  <div key={f.id}>
                    <dt className="inline text-xs font-bold text-violet-900">{f.label}: </dt>
                    <dd className="inline">{overview.answers[f.id]}</dd>
                  </div>
                ) : null
              )}
            </dl>
            {overview.extras.length ? (
              <div>
                <p className="text-xs font-bold text-violet-900">Extra details</p>
                <ul className="mt-0.5 space-y-0.5">
                  {overview.extras.map((x) => (
                    <li key={x}>• {x}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" disabled={aiBusy !== null} onClick={() => ai("all")} className={aiButton}>
          {aiBusy === "all" ? "Filling… (up to a minute)" : "✨ Fill empty ones with AI"}
        </button>
        {aiError ? <span className="text-xs font-semibold text-danger">{aiError}</span> : null}
      </div>

      <div className="mt-3 space-y-3">
        {CHECKIN_NOTE_FIELDS.map((f) => (
          <label key={f.id} className="block">
            <span className="flex items-center gap-2">
              <span className="text-xs font-bold">{f.label}</span>
              <button
                type="button"
                disabled={aiBusy !== null}
                onClick={(e) => {
                  e.preventDefault();
                  ai(f.id);
                }}
                title="Fill this one in from their recorded calls"
                className="ml-auto text-xs font-bold text-accent hover:underline disabled:opacity-50"
              >
                {aiBusy === f.id ? "✨ …" : "✨ AI"}
              </button>
            </span>
            <textarea
              rows={f.id === "hours" || f.id === "format" || f.id === "meet" ? 1 : 2}
              className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
              placeholder={f.placeholder}
              value={values[f.id] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
              onBlur={() => save(f.id)}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
