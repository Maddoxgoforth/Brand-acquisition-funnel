"use client";

import { useState } from "react";

import { formatAppointment, type Lead } from "@/lib/crm/constants";

// "💬 Text" in the lead panel (owner, Dec 16 2026). The CRM can't send texts
// itself, so this opens the closer's own Messages app (iMessage on a Mac,
// Messages on a phone) with the lead's number and the message already typed
// in; they just press send (and can still change it there). "Edit text"
// picks another message or changes the wording first, and "Save as my
// default" keeps their own version of a message on this computer. Uses an
// sms: link, so nothing goes through the CRM and the text comes from the
// closer's own number.

const SAVED_KEY = "crm.textTemplates";
const NAME = "{name}";

// {name} becomes the lead's first name. Casual on purpose (owner, Dec 16 2026).
const DEFAULTS: { id: string; label: string; text: string; when?: (l: Lead) => boolean }[] = [
  {
    id: "optin",
    label: "Just opted in",
    text: `yo ${NAME}, saw you just opted in for the free course. gonna give you a quick call to get you set up with everything`,
  },
  {
    id: "missed",
    label: "Missed your call",
    text: `yo ${NAME}, just tried calling you about the free course. when's a good time to hop on a quick call?`,
  },
  {
    id: "reminder",
    label: "Call reminder",
    text: `yo ${NAME}, just a reminder about our call {time}. talk soon`,
    when: (l) => Boolean(l.customerCallAt ?? l.appointmentAt),
  },
  {
    id: "checkin",
    label: "Customer check-in",
    text: `yo ${NAME}, checking in to see how everything's going with base44. you got a few min for a quick call today?`,
    when: (l) => Boolean(l.customerStatus),
  },
];

function saved(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(SAVED_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function fill(template: string, lead: Lead) {
  const first = (lead.name || "").trim().split(/\s+/)[0];
  const callAt = lead.customerCallAt ?? lead.appointmentAt;
  const tz = lead.customerCallAt ? lead.customerCallTz : lead.appointmentTz;
  return template
    .replaceAll(` ${NAME}`, first ? ` ${first}` : "")
    .replaceAll(NAME, first)
    .replaceAll("{time}", callAt ? formatAppointment(callAt, tz) : "our call");
}

const smsHref = (lead: Lead, text: string) => `sms:${lead.phoneE164}&body=${encodeURIComponent(text)}`;

export default function TextLead({ lead }: { lead: Lead }) {
  const options = DEFAULTS.filter((d) => !d.when || d.when(lead));
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState(options[0].id);
  const [text, setText] = useState("");
  const [savedNote, setSavedNote] = useState(false);
  if (!lead.phoneE164 || lead.blockedAt || lead.status === "do_not_call") return null;

  const templateFor = (id: string) => saved()[id] ?? DEFAULTS.find((d) => d.id === id)!.text;
  const choose = (id: string) => {
    setPick(id);
    setText(fill(templateFor(id), lead));
    setSavedNote(false);
  };

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        {/* One click: Messages opens with the first message typed in. */}
        <a
          href={smsHref(lead, fill(templateFor(options[0].id), lead))}
          className="rounded-full border border-border px-4 py-2 text-sm font-bold hover:border-accent"
        >
          💬 Text
        </a>
        <button
          type="button"
          onClick={() => {
            setEditing(true);
            choose(options[0].id);
          }}
          className="text-xs font-bold text-accent hover:underline"
        >
          ✏️ Edit text
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => choose(o.id)}
            className={`rounded-full border px-3 py-1 text-xs font-bold ${
              pick === o.id ? "border-accent bg-accent text-white" : "border-border hover:border-accent"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setSavedNote(false);
        }}
        rows={3}
        className="w-full rounded-lg border border-border px-3 py-2 outline-none focus:border-accent"
      />
      <div className="flex flex-wrap items-center gap-3">
        <a href={smsHref(lead, text)} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-white hover:bg-accent-dim">
          Open in Messages
        </a>
        <button
          type="button"
          onClick={() => {
            // Saved with the lead's first name turned back into {name}, so it
            // works for every lead.
            const first = (lead.name || "").trim().split(/\s+/)[0];
            const template = first ? text.split(first).join(NAME) : text;
            window.localStorage.setItem(SAVED_KEY, JSON.stringify({ ...saved(), [pick]: template }));
            setSavedNote(true);
          }}
          className="text-xs font-bold text-accent hover:underline"
        >
          Save as my default
        </button>
        <button type="button" onClick={() => setEditing(false)} className="text-xs font-bold text-muted hover:text-foreground">
          Close
        </button>
        {savedNote ? <span className="text-xs font-bold text-emerald-700">Saved for next time</span> : null}
      </div>
      <p className="text-xs text-muted">
        Opens Messages with this text typed in. Check it and press send. It comes from your own number.
      </p>
    </div>
  );
}
