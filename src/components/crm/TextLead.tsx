"use client";

import { useState } from "react";

import { formatAppointment, type Lead } from "@/lib/crm/constants";

// "💬 Text" in the lead panel (owner, Dec 16 2026). The CRM can't send texts
// itself, so this opens the closer's own Messages app (iMessage on a Mac,
// Messages on a phone) with the lead's number and the message already typed
// in; they just press send. The box next to the button always shows the
// message that will be sent: click in it to edit, or click a preset under it
// to swap the message in. "Save as my default" keeps their own wording of the
// chosen message on this computer. Uses an sms: link, so nothing goes through
// the CRM and the text comes from the closer's own number.

const SAVED_KEY = "crm.textTemplates";
const NAME = "{name}";

// {name} becomes the lead's first name, {time} the scheduled call. Casual on
// purpose (owner, Dec 16 2026). The first one is the main 💬 Text button; the
// rest are one-click presets under it.
const DEFAULTS: { id: string; label: string; text: string; when?: (l: Lead) => boolean }[] = [
  {
    id: "optin",
    label: "Just opted in",
    text: `yo ${NAME}, saw you just opted in for the free course. gonna give you a quick call to get you set up with everything`,
  },
  {
    id: "tried",
    label: "Tried calling, no answer",
    text: `yo ${NAME}, tried calling you a couple times but couldn't get through. when's a good time to call you back?`,
  },
  {
    id: "missed_scheduled",
    label: "Missed our scheduled call",
    text: `yo ${NAME}, we had a call set for {time} but i don't think you were able to pick up. when's a good time to try again?`,
    when: (l) => Boolean(l.customerCallAt ?? l.appointmentAt),
  },
  {
    id: "reminder",
    label: "Call reminder",
    text: `yo ${NAME}, just a reminder about our call {time}. talk soon`,
    when: (l) => Boolean(l.customerCallAt ?? l.appointmentAt),
  },
  {
    id: "calling_now",
    label: "Calling you now",
    text: `yo ${NAME}, calling you right now, pick up if you can`,
  },
  {
    id: "follow_up",
    label: "Following up",
    text: `yo ${NAME}, just following up. you still want help getting set up with the free course?`,
    when: (l) => !l.customerStatus,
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

// Which message the box starts with, from where the lead is (owner, Dec 16
// 2026): To dial → "just opted in"; No answer 1-3 → "tried calling";
// Callback / Appointment / strategy call → "reminder" before the time,
// "missed our scheduled call" after it; customers → "check-in".
function startingMessage(lead: Lead, available: string[]): string {
  const callAt = lead.customerCallAt ?? lead.appointmentAt;
  const scheduled = (lead.customerStatus === "mid_call" || lead.customerStatus === "high_call" || lead.customerStatus === "no_show") ||
    (!lead.customerStatus && (lead.status === "callback" || lead.status === "appointment"));
  let id = "optin";
  if (scheduled && callAt) id = new Date(callAt).getTime() < Date.now() ? "missed_scheduled" : "reminder";
  else if (lead.customerStatus) id = "checkin";
  else if (lead.status === "new") id = "optin";
  else if (lead.status.startsWith("no_answer")) id = "tried";
  else id = "follow_up";
  return available.includes(id) ? id : available[0];
}

export default function TextLead({ lead }: { lead: Lead }) {
  const options = DEFAULTS.filter((d) => !d.when || d.when(lead));
  const templateFor = (id: string) =>
    (typeof window !== "undefined" ? saved()[id] : undefined) ?? DEFAULTS.find((d) => d.id === id)!.text;
  const [pick, setPick] = useState(() => startingMessage(lead, options.map((o) => o.id)));
  const [text, setText] = useState(() => fill(templateFor(startingMessage(lead, options.map((o) => o.id))), lead));
  const [savedNote, setSavedNote] = useState(false);
  if (!lead.phoneE164 || lead.blockedAt || lead.status === "do_not_call") return null;

  const choose = (id: string) => {
    setPick(id);
    setText(fill(templateFor(id), lead));
    setSavedNote(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <a
          href={smsHref(lead, text)}
          className="shrink-0 rounded-full bg-accent px-4 py-2 text-sm font-bold text-white hover:bg-accent-dim"
          title="Opens Messages with this text typed in. Check it and press send."
        >
          💬 Text
        </a>
        <textarea
          aria-label="Text message to send"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSavedNote(false);
          }}
          rows={3}
          className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
        />
      </div>
      {/* Presets: clicking one puts its message in the box above. */}
      <div className="flex flex-wrap items-center gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => choose(o.id)}
            title={fill(templateFor(o.id), lead)}
            className={`rounded-full border px-3 py-1 text-xs font-bold ${
              pick === o.id ? "border-accent bg-accent/10 text-accent" : "border-border text-muted hover:border-accent hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        ))}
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
          className="ml-auto text-xs font-bold text-muted hover:text-accent"
          title="Use this wording for this message from now on (this computer)"
        >
          {savedNote ? "Saved ✓" : "Save as my default"}
        </button>
      </div>
    </div>
  );
}
