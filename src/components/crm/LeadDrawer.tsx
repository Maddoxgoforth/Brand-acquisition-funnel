"use client";

import CallNowBadge, { AffiliateBadge } from "./CallNowBadge";
import LiveCallBadge from "./LiveCallBadge";
import { useEffect, useState } from "react";

import {
  SOURCES,
  CUSTOMER_STATUSES,
  STATUSES,
  customerStatusLabel,
  formatAppointment,
  planLabel,
  type Lead,
  type LeadEvent,
  type CustomerStatusId,
  type StatusId,
} from "@/lib/crm/constants";
import CallEntry from "./CallEntry";
import CheckinNotes from "./CheckinNotes";
import TextLead from "./TextLead";
import { crmFetch, timeAgo } from "./api";

export type LeadPatch = Partial<
  Pick<Lead, "name" | "phone" | "email" | "notes" | "status" | "extra">
> & {
  appointment?: { date: string; time: string; timeZone: string } | null;
  recordingUrl?: string;
};

const field =
  "w-full rounded-lg border border-border px-3 py-2 outline-none focus:border-accent";

const statusLabel = (id: string) =>
  STATUSES.find((s) => s.id === id)?.label ?? id;

function describe(event: LeadEvent) {
  if (event.type === "reoptin") {
    const back = event.data.from && event.data.from !== "new"
      ? event.data.from === "closed" || event.data.from === "do_not_call"
        ? ` (kept in ${statusLabel(event.data.from)})`
        : ` (moved back from ${statusLabel(event.data.from)} to To dial)`
      : "";
    return `Opted in again${back}`;
  }
  if (event.type === "appointment") {
    const what = event.data.kind === "callback" ? "Callback" : "Appointment";
    return event.data.at
      ? `${what} set for ${formatAppointment(event.data.at, event.data.timeZone || null)}`
      : `${what} time cleared`;
  }
  if (event.type === "close") {
    return `Updated the close (${planLabel(event.data.plan ?? null)})`;
  }
  if (event.type === "inbound") {
    if (event.data.result === "answered") return "Answered their call back";
    if (event.data.result === "voicemail") return `They left a ${event.data.seconds ?? ""}s voicemail`;
    return "📞 They called back and nobody answered";
  }
  if (event.type === "customer") {
    if (event.data.auto) {
      return `📞 Moved to ${customerStatusLabel(event.data.to)} automatically (${
        event.data.from === "not_interested" ? "14 days after Not interested" : "7 days after the sale"
      })`;
    }
    const extra = event.data.callAt
      ? ` · call ${formatAppointment(event.data.callAt, event.data.callTz || null)}`
      : event.data.cash
      ? ` · $${Number(event.data.cash).toLocaleString("en-US")} collected of $${Number(event.data.price).toLocaleString("en-US")}`
      : "";
    return `Customers board: ${customerStatusLabel(event.data.from)} → ${customerStatusLabel(event.data.to)}${extra}`;
  }
  if (event.type === "note") return event.data.text ?? "Note";
  if (event.type === "block") {
    return event.data.action === "unblocked" ? "Unblocked their number" : "🚫 Blocked their number";
  }
  if (event.type === "claim") {
    if (event.data.action === "released" && event.data.reason === "no_answer_8h") {
      return `Unclaimed automatically after 8 hours in No answer${event.data.from ? ` (was ${event.data.from})` : ""}`;
    }
    if (event.data.action === "released") return "Released the claim";
    if (event.data.action === "took over") return `Took over the lead from ${event.data.from ?? "a teammate"}`;
    return "Claimed the lead";
  }
  if (event.type === "status") {
    const plan = event.data.to === "closed" && event.data.plan ? ` (${planLabel(event.data.plan)})` : "";
    return `Moved from ${statusLabel(event.data.from)} to ${statusLabel(event.data.to)}${plan}`;
  }
  return `Added (${event.data.via ?? "manual"})`;
}

// Render with key={lead.id} so the form resets when a different lead opens.
export default function LeadDrawer({
  lead,
  askOutcome,
  canCall,
  onClose,
  onSave,
  onDelete,
  onCall,
  onReschedule,
  onEditClose,
  me,
  myName,
  isOwner,
  onClaim,
  onBlock,
  onLeadUpdated,
  onError,
  onCustomerMove,
}: {
  lead: Lead;
  askOutcome: boolean;
  canCall: boolean;
  onClose: () => void;
  onSave: (patch: LeadPatch) => Promise<LeadEvent[] | null>;
  onDelete: () => void;
  onCall: () => void;
  onReschedule: () => void;
  onEditClose: () => void;
  me: string;
  // First name used in the ready-made texts ("Maddox" for the owner).
  myName: string;
  isOwner: boolean;
  onClaim: (claim: boolean) => Promise<LeadEvent[] | null>;
  onBlock: (blocked: boolean) => Promise<LeadEvent[] | null>;
  onLeadUpdated: (lead: Lead) => void;
  onError: (e: unknown) => void;
  // Set when opened from the Customers tab: the Status buttons are then the
  // Customers board columns instead of the dialing statuses (owner, Nov 25).
  onCustomerMove?: (status: CustomerStatusId) => void;
}) {
  const [name, setName] = useState(lead.name);
  const [phone, setPhone] = useState(lead.phone);
  const [email, setEmail] = useState(lead.email);
  const [notes, setNotes] = useState(lead.notes);
  const [recordingUrl, setRecordingUrl] = useState(lead.recordingUrl ?? "");
  const [events, setEvents] = useState<LeadEvent[] | null>(null);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");

  useEffect(() => {
    let cancelled = false;
    crmFetch<{ events: LeadEvent[] }>(`/api/crm/leads/${lead.id}`)
      .then((data) => {
        if (!cancelled) setEvents(data.events);
      })
      .catch(() => {
        if (!cancelled) setEvents([]);
      });
    return () => {
      cancelled = true;
    };
    // Refetch when the lead changes underneath us (status move, new call).
  }, [lead.id, lead.updatedAt, lead.callCount]);

  async function save(patch: LeadPatch) {
    const next = await onSave(patch);
    if (next) setEvents(next);
  }

  const claim = (value: boolean) => async () => {
    const next = await onClaim(value);
    if (next) setEvents(next);
  };

  const block = (value: boolean) => async () => {
    const next = await onBlock(value);
    if (next) setEvents(next);
  };

  function saveIfChanged(key: "name" | "phone" | "email" | "notes", value: string) {
    if (value !== lead[key]) save({ [key]: value });
  }

  function setExtra(key: string, value: string | null) {
    const extra = { ...lead.extra };
    if (value === null || value.trim() === "") delete extra[key];
    else extra[key] = value;
    save({ extra });
  }

  const list = SOURCES.find((s) => s.id === lead.source);
  const extraEntries = Object.entries(lead.extra);

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-background shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start gap-3 border-b border-border px-6 py-5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-widest text-accent">
              {list?.label}
            </p>
            <h2 className="mt-1 truncate text-xl font-extrabold">
              {lead.name || "No name"}
            </h2>
            <CallNowBadge lead={lead} className="mt-1 text-xs" />
            <AffiliateBadge lead={lead} className="mt-1 ml-1 text-xs" />
            <p className="text-xs text-muted">
              Added {timeAgo(lead.createdAt)}
              {lead.optInCount > 1
                ? ` · opted in ${lead.optInCount}×, latest ${timeAgo(lead.lastOptInAt)}`
                : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full px-3 py-1 text-xl text-muted hover:bg-background-elevated"
          >
            ×
          </button>
        </header>

        <div className="space-y-6 px-6 py-5">
          <LiveCallBadge lead={lead} me={me} large className="w-full text-center" />
          {lead.missedCallAt ? (
            <section className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm">
              <p className="font-extrabold text-red-700">
                📞 They called back {timeAgo(lead.missedCallAt)} and nobody answered.
              </p>
              {lead.hasVoicemail ? (
                <>
                  <p className="mt-1 text-xs font-bold text-red-700">🎙️ Voicemail</p>
                  <audio className="mt-1 w-full" controls preload="none" src={`/api/crm/leads/${lead.id}/voicemail`} />
                </>
              ) : null}
              <p className="mt-1 text-xs text-red-700/80">Calling them back clears this.</p>
            </section>
          ) : null}

          {Object.keys(lead.attribution).length > 0 ? (
            <section className="rounded-xl border border-border px-4 py-3 text-sm">
              <h3 className="text-xs font-bold uppercase tracking-widest text-muted">Came from</h3>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                {[
                  ["Source", lead.attribution.utm_source],
                  ["Campaign", lead.attribution.utm_campaign],
                  ["Ad set", lead.attribution.utm_term],
                  ["Ad", lead.attribution.utm_content],
                  ["Medium", lead.attribution.utm_medium],
                  ["Landing page", lead.attribution.landing_page],
                ]
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="font-semibold text-muted">{k}</dt>
                      <dd className="truncate">{v}</dd>
                    </div>
                  ))}
              </dl>
            </section>
          ) : null}

          {askOutcome ? (
            <p className="rounded-xl bg-background-elevated px-4 py-3 text-sm font-semibold">
              Call ended. How did it go? Pick where this lead belongs below.
            </p>
          ) : null}

          {onCustomerMove && lead.customerStatus ? (
          <section>
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              Customer status
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {CUSTOMER_STATUSES.map((status) => (
                <button
                  key={status.id}
                  type="button"
                  title={status.hint}
                  onClick={() => status.id !== lead.customerStatus && onCustomerMove(status.id)}
                  className={`rounded-lg border px-3 py-2 text-sm font-bold transition-colors ${
                    status.id === lead.customerStatus
                      ? "border-accent bg-accent text-white"
                      : "border-border hover:border-accent"
                  }`}
                >
                  {status.label}
                </button>
              ))}
            </div>
            {lead.customerStatus === "mid_call" || lead.customerStatus === "high_call" ? (
              <div className="mt-3 flex items-center justify-between rounded-xl bg-background-elevated px-4 py-3 text-sm">
                <span>
                  <span className="font-bold">Strategy call: </span>
                  {lead.customerCallAt ? formatAppointment(lead.customerCallAt, lead.customerCallTz) : "No time set"}
                </span>
                <button type="button" onClick={() => onCustomerMove(lead.customerStatus!)} className="font-bold text-accent hover:underline">
                  Change
                </button>
              </div>
            ) : null}
            {lead.customerStatus === "mid_closed" || lead.customerStatus === "high_closed" ? (
              <div className="mt-3 rounded-xl bg-background-elevated px-4 py-3 text-sm">
                <div className="flex items-center justify-between">
                  <span>
                    <span className="font-bold">Cash collected: </span>
                    {lead.customerCashCollected != null ? `$${lead.customerCashCollected.toLocaleString("en-US")}` : "Not entered"}
                    {lead.customerClosePrice != null ? ` of $${lead.customerClosePrice.toLocaleString("en-US")} total` : ""}
                  </span>
                  <button type="button" onClick={() => onCustomerMove(lead.customerStatus!)} className="font-bold text-accent hover:underline">
                    Edit
                  </button>
                </div>
                {lead.customerPaymentSplit ? (
                  <p className="mt-1 whitespace-pre-wrap text-muted">{lead.customerPaymentSplit}</p>
                ) : null}
              </div>
            ) : null}
          </section>
          ) : (
          <section>
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              Status
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {STATUSES.map((status) => (
                <button
                  key={status.id}
                  type="button"
                  onClick={() =>
                    status.id !== lead.status && save({ status: status.id as StatusId })
                  }
                  className={`rounded-lg border px-3 py-2 text-sm font-bold transition-colors ${
                    status.id === lead.status
                      ? "border-accent bg-accent text-white"
                      : "border-border hover:border-accent"
                  }`}
                >
                  {status.label}
                </button>
              ))}
            </div>
          </section>
          )}

          {lead.status === "closed" ? (
            <section className="flex items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3">
              {lead.hasPaymentProof ? (
                <a
                  href={`/api/crm/leads/${lead.id}/payment-proof?v=${lead.updatedAt}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0"
                  title="Open the payment screenshot"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/crm/leads/${lead.id}/payment-proof?v=${lead.updatedAt}`}
                    alt="Payment screenshot"
                    className="h-16 w-16 rounded-lg border border-emerald-200 bg-white object-cover"
                  />
                </a>
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">Closed</p>
                <p className="font-extrabold text-emerald-900">{planLabel(lead.closePlan)}</p>
                <p className="truncate text-xs text-emerald-800">
                  {lead.closedByName ? `By ${lead.closedByName}` : ""}
                  {lead.closedAt ? ` · ${timeAgo(lead.closedAt)}` : ""}
                  {!lead.hasPaymentProof ? " · no payment screenshot" : ""}
                </p>
              </div>
              <button type="button" onClick={onEditClose} className="shrink-0 text-sm font-bold text-emerald-700 hover:underline">
                {lead.closePlan && lead.hasPaymentProof ? "Change" : "Add details"}
              </button>
            </section>
          ) : null}

          {lead.status === "closed" ? (
            <section className="rounded-xl bg-emerald-50 px-4 py-3">
              <label className="text-xs font-bold uppercase tracking-widest text-emerald-700" htmlFor="recording-url">
                Call recording link (optional)
              </label>
              <div className="mt-2 flex gap-2">
                <input
                  id="recording-url"
                  type="url"
                  className={`${field} bg-background text-sm`}
                  placeholder="https://… (Loom, Google Drive, Fathom)"
                  value={recordingUrl}
                  onChange={(e) => setRecordingUrl(e.target.value)}
                  onBlur={() => {
                    if (recordingUrl.trim() !== (lead.recordingUrl ?? "")) {
                      save({ recordingUrl: recordingUrl.trim() });
                    }
                  }}
                />
                {lead.recordingUrl ? (
                  <a
                    href={lead.recordingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    Open
                  </a>
                ) : null}
              </div>
            </section>
          ) : null}

          {lead.status === "appointment" || lead.status === "callback" ? (
            <section className="flex items-center gap-3 rounded-xl bg-violet-50 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-widest text-violet-700">
                  {lead.status === "callback" ? "Call back" : "Appointment"}
                </p>
                <p className="font-bold text-violet-900">
                  {lead.appointmentAt
                    ? formatAppointment(lead.appointmentAt, lead.appointmentTz)
                    : "No time set"}
                </p>
              </div>
              <button type="button" onClick={onReschedule} className="text-sm font-bold text-violet-700 hover:underline">
                {lead.appointmentAt ? "Change" : "Set time"}
              </button>
            </section>
          ) : null}

          <section className="flex items-center gap-3 rounded-xl border border-border px-4 py-3">
            <p className="min-w-0 flex-1 truncate text-sm">
              {lead.claimedById ? (
                <>
                  👤 Claimed by{" "}
                  <strong>{lead.claimedById === me ? "you" : lead.claimedByName || "a teammate"}</strong>
                  {lead.claimedAt ? <span className="text-muted"> · {timeAgo(lead.claimedAt)}</span> : null}
                </>
              ) : (
                <span className="text-muted">Nobody has claimed this lead yet.</span>
              )}
            </p>
            {!lead.claimedById ? (
              <button type="button" onClick={claim(true)} className="shrink-0 rounded-full bg-accent px-4 py-1.5 text-sm font-bold text-white hover:bg-accent-dim">
                Claim
              </button>
            ) : lead.claimedById === me ? (
              <button type="button" onClick={claim(false)} className="shrink-0 text-sm font-bold text-muted hover:underline">
                Release
              </button>
            ) : isOwner ? (
              <span className="flex shrink-0 gap-3">
                <button type="button" onClick={claim(true)} className="text-sm font-bold text-accent hover:underline">
                  Take over
                </button>
                <button type="button" onClick={claim(false)} className="text-sm font-bold text-muted hover:underline">
                  Release
                </button>
              </span>
            ) : null}
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              Contact
            </h3>
            <input className={field} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => saveIfChanged("name", name)} />
            <div className="flex gap-2">
              <input className={field} placeholder="Phone number" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => saveIfChanged("phone", phone)} />
              <button
                type="button"
                onClick={onCall}
                disabled={!canCall || !lead.phoneE164 || lead.status === "do_not_call" || Boolean(lead.blockedAt)}
                className="shrink-0 rounded-full bg-accent px-5 font-bold text-white transition-colors hover:bg-accent-dim disabled:opacity-40"
              >
                Call
              </button>
            </div>
            <TextLead lead={lead} me={myName} />
            {lead.phone && !lead.phoneE164 ? (
              <p className="text-xs text-danger">
                This number can&apos;t be dialed as written. Use a 10-digit US number or
                start with + and the country code.
              </p>
            ) : null}
            {lead.status === "do_not_call" ? (
              <p className="text-xs text-danger">Marked do not call. Calling is blocked.</p>
            ) : null}
            {lead.blockedAt ? (
              <div className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                <span className="flex-1 font-bold">
                  🚫 Number blocked{lead.blockedByName ? ` by ${lead.blockedByName}` : ""} {timeAgo(lead.blockedAt)}.
                  Their calls are rejected and the CRM won&apos;t dial them.
                </span>
                <button
                  type="button"
                  onClick={block(false)}
                  className="shrink-0 rounded-full border border-red-300 px-3 py-1 font-bold hover:bg-red-100"
                >
                  Unblock
                </button>
              </div>
            ) : lead.phone ? (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Block ${lead.phone}? They won't be able to call your number, and nobody can call them from the CRM.`)) {
                    block(true)();
                  }
                }}
                className="text-xs font-bold text-danger hover:underline"
              >
                🚫 Block this number
              </button>
            ) : null}
            <input className={field} placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={() => saveIfChanged("email", email)} />
            <p className="text-xs text-muted">
              {lead.callCount} call{lead.callCount === 1 ? "" : "s"} from the CRM
              {lead.lastCalledAt ? `, last ${timeAgo(lead.lastCalledAt)}` : ""}
            </p>
          </section>

          {lead.customerStatus ? (
            <CheckinNotes lead={lead} onSaved={onLeadUpdated} onError={onError} />
          ) : null}

          <section>
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              Notes
            </h3>
            <textarea
              className={`${field} mt-2 h-28`}
              placeholder="What happened on the call, when to call back…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => saveIfChanged("notes", notes)}
            />
          </section>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              Other info
            </h3>
            <div className="mt-2 space-y-2">
              {extraEntries.length === 0 ? (
                <p className="text-sm text-muted">Nothing extra saved for this lead.</p>
              ) : null}
              {extraEntries.map(([key, value]) => (
                <div key={key} className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-muted">{key}</p>
                    <textarea
                      className={`${field} mt-1 text-sm`}
                      rows={Math.min(4, Math.ceil(value.length / 40) || 1)}
                      defaultValue={value}
                      onBlur={(e) => e.target.value !== value && setExtra(key, e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setExtra(key, null)}
                    aria-label={`Remove ${key}`}
                    className="mt-6 rounded-full px-2 text-muted hover:text-danger"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="flex gap-2 pt-1">
                <input className={`${field} text-sm`} placeholder="Field name" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
                <input className={`${field} text-sm`} placeholder="Value" value={newValue} onChange={(e) => setNewValue(e.target.value)} />
                <button
                  type="button"
                  disabled={!newKey.trim() || !newValue.trim()}
                  onClick={() => {
                    setExtra(newKey.trim(), newValue);
                    setNewKey("");
                    setNewValue("");
                  }}
                  className="shrink-0 rounded-lg border border-border px-3 text-sm font-bold hover:border-accent disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            </div>
          </section>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-widest text-muted">
              History
            </h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {events === null ? <li className="text-muted">Loading…</li> : null}
              {events?.map((event) =>
                event.type === "call" ? (
                  <CallEntry key={event.id} leadId={lead.id} event={event} onSaved={setEvents} />
                ) : (
                  <li key={event.id} className="flex justify-between gap-3">
                    <span>
                      {describe(event)}
                      {event.actorName ? (
                        <span className="text-muted"> · {event.actorName}</span>
                      ) : null}
                    </span>
                    <span className="shrink-0 text-muted">{timeAgo(event.createdAt)}</span>
                  </li>
                )
              )}
            </ul>
          </section>

          <button
            type="button"
            onClick={() => {
              if (window.confirm("Delete this lead for good? This can't be undone.")) onDelete();
            }}
            className="text-sm font-bold text-danger hover:underline"
          >
            Delete lead
          </button>
        </div>
      </aside>
    </div>
  );
}
