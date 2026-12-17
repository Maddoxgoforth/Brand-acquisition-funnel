"use client";

import { useState } from "react";

import type { LeadEvent } from "@/lib/crm/constants";
import { crmFetch, timeAgo } from "./api";

type Review = {
  summary: string;
  score: number;
  outcome: string;
  wentWell: string[];
  improve: string[];
  objections: string[];
  nextStep: string;
};

function parseReview(raw: string | undefined): Review | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Review;
  } catch {
    return null;
  }
}

// The AI's grade of a recorded call (owner, Dec 16 2026; callReview.ts).
function ReviewBox({ review, transcript }: { review: Review; transcript?: string }) {
  const [open, setOpen] = useState(false);
  const color = review.score >= 8 ? "bg-emerald-600" : review.score >= 5 ? "bg-amber-500" : "bg-red-600";
  const list = (title: string, items: string[], icon: string) =>
    items.length ? (
      <div>
        <p className="text-xs font-bold text-muted">{title}</p>
        <ul className="mt-0.5 space-y-0.5">
          {items.map((t) => (
            <li key={t}>
              {icon} {t}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <div className="space-y-2 rounded-lg bg-background-elevated p-3 text-sm">
      <div className="flex items-center gap-2">
        <span className={`rounded-md px-2 py-0.5 text-xs font-extrabold text-white ${color}`}>{review.score}/10</span>
        <span className="font-bold">🤖 AI review</span>
        <span className="truncate text-xs text-muted">· {review.outcome}</span>
      </div>
      <p>{review.summary}</p>
      {open ? (
        <>
          {list("What went well", review.wentWell, "✅")}
          {list("Do better next time", review.improve, "🎯")}
          {list("Objections", review.objections, "🧱")}
          {review.nextStep ? (
            <p>
              <span className="text-xs font-bold text-muted">Next step: </span>
              {review.nextStep}
            </p>
          ) : null}
          {transcript ? (
            <details>
              <summary className="cursor-pointer text-xs font-bold text-accent">Transcript</summary>
              <p className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap text-xs text-muted">{transcript}</p>
            </details>
          ) : null}
        </>
      ) : null}
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-bold text-accent hover:underline">
        {open ? "Show less" : "Show full review"}
      </button>
    </div>
  );
}

// One call in a lead's history: who called, its recording (if the lead
// picked up), the AI review, and notes on the call.
export default function CallEntry({
  leadId,
  event,
  onSaved,
}: {
  leadId: string;
  event: LeadEvent;
  onSaved: (events: LeadEvent[]) => void;
}) {
  const [notes, setNotes] = useState(event.data.notes ?? "");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const review = parseReview(event.data.review);

  async function runReview() {
    setReviewing(true);
    setReviewError(null);
    try {
      const data = await crmFetch<{ events: LeadEvent[] }>(
        `/api/crm/leads/${leadId}/calls/${event.id}/review`,
        { method: "POST", body: {} }
      );
      onSaved(data.events);
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : "Review failed");
    }
    setReviewing(false);
  }

  async function save() {
    if (notes === (event.data.notes ?? "")) return;
    setStatus("saving");
    try {
      const data = await crmFetch<{ events: LeadEvent[] }>(
        `/api/crm/leads/${leadId}/calls/${event.id}`,
        { method: "PATCH", body: { notes } }
      );
      onSaved(data.events);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <li className="space-y-2 rounded-xl border border-border p-3">
      <div className="flex justify-between gap-3">
        <span className="font-semibold">
          Call{event.actorName ? ` by ${event.actorName}` : ""}
        </span>
        <span className="shrink-0 text-muted">{timeAgo(event.createdAt)}</span>
      </div>
      {event.data.recordingSid ? (
        <div>
          <p className="text-xs font-bold text-muted">
            🎧 Recording
            {event.data.recordingSeconds ? ` · ${Math.floor(Number(event.data.recordingSeconds) / 60)}:${String(Number(event.data.recordingSeconds) % 60).padStart(2, "0")}` : ""}
          </p>
          <audio className="mt-1 w-full" controls preload="none" src={`/api/crm/leads/${leadId}/calls/${event.id}/recording`} />
        </div>
      ) : null}
      {review ? (
        <ReviewBox review={review} transcript={event.data.transcript} />
      ) : event.data.recordingSid ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            disabled={reviewing || event.data.reviewStatus === "working"}
            onClick={runReview}
            className="rounded-full border border-border px-3 py-1 font-bold hover:border-accent disabled:opacity-50"
          >
            {reviewing || event.data.reviewStatus === "working" ? "🤖 Reviewing… (up to a minute)" : "🤖 AI review"}
          </button>
          {reviewError || event.data.reviewError ? (
            <span className="text-danger">{reviewError || event.data.reviewError}</span>
          ) : null}
        </div>
      ) : null}
      <textarea
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value);
          setStatus("idle");
        }}
        onBlur={save}
        placeholder="Notes on this call…"
        rows={2}
        className="w-full rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-accent"
      />
      {status === "saving" ? <p className="text-xs text-muted">Saving…</p> : null}
      {status === "saved" ? <p className="text-xs text-muted">Saved</p> : null}
      {status === "error" ? <p className="text-xs text-danger">Couldn&apos;t save. Try again.</p> : null}
    </li>
  );
}
