"use client";

import { useState } from "react";

import { formatAppointment, type Lead } from "@/lib/crm/constants";

// "💬 Text" in the lead panel (owner, Dec 16 2026). The CRM can't send texts
// itself, so this opens the closer's own Messages app (iMessage on a Mac,
// Messages on a phone) with the lead's number and a ready-made message filled
// in; they just press send. Uses an sms: link, so nothing goes through the
// CRM's servers and the text comes from the closer's own number.

function templates(lead: Lead, me: string) {
  const first = (lead.name || "").trim().split(/\s+/)[0];
  const hi = `Hey${first ? ` ${first}` : ""}! ${me === "Maddox" ? "It's Maddox." : `This is ${me} from Maddox's team.`}`;
  const list: { id: string; label: string; text: string }[] = [
    {
      id: "missed",
      label: "Missed your call",
      text: `${hi} I just tried calling you about the free course you signed up for. When's a good time to talk?`,
    },
  ];
  const callAt = lead.customerCallAt ?? lead.appointmentAt;
  const tz = lead.customerCallAt ? lead.customerCallTz : lead.appointmentTz;
  if (callAt) {
    list.push({
      id: "reminder",
      label: "Call reminder",
      text: `${hi} Just a reminder about our call on ${formatAppointment(callAt, tz)}. Talk soon!`,
    });
  }
  if (lead.customerStatus) {
    list.push({
      id: "checkin",
      label: "Customer check-in",
      text: `${hi} Checking in to see how everything's going with Base44. Do you have a few minutes for a quick call today?`,
    });
  }
  list.push({ id: "blank", label: "Blank", text: `${hi} ` });
  return list;
}

export default function TextLead({ lead, me }: { lead: Lead; me: string }) {
  const options = templates(lead, me.split(" ")[0] || me);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(options[0].id);
  const [text, setText] = useState(options[0].text);
  if (!lead.phoneE164 || lead.blockedAt || lead.status === "do_not_call") return null;

  // macOS and iOS both read "sms:NUMBER&body=TEXT".
  const href = `sms:${lead.phoneE164}&body=${encodeURIComponent(text)}`;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border border-border px-4 py-2 text-sm font-bold hover:border-accent"
      >
        💬 Text
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => {
              setPick(o.id);
              setText(o.text);
            }}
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
        onChange={(e) => setText(e.target.value)}
        rows={3}
        className="w-full rounded-lg border border-border px-3 py-2 outline-none focus:border-accent"
      />
      <div className="flex items-center gap-3">
        <a href={href} className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-white hover:bg-accent-dim">
          Open in Messages
        </a>
        <button type="button" onClick={() => setOpen(false)} className="text-xs font-bold text-muted hover:text-foreground">
          Close
        </button>
      </div>
      <p className="text-xs text-muted">
        Opens Messages with this text typed in. Check it and press send. It comes from your own number.
      </p>
    </div>
  );
}
