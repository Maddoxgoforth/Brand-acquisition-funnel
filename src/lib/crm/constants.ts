// Shared by the CRM's server code and client UI. Keep this file free of
// server-only imports.

export const SOURCES = [
  {
    id: "free_course_application",
    label: "Organic opt-ins",
    group: "applications",
    description:
      "Free course opt-ins from the main page (link in bio, posts): organic traffic.",
  },
  {
    id: "ad_free_course_application",
    label: "Ad opt-ins",
    group: "applications",
    description:
      "Free course opt-ins from the ad funnel (/free-training quiz + video): cold traffic.",
  },
  // One list since Nov 23 2026 (owner): the old "Past free course" and
  // "High-ticket mentorship applications" lists were merged here. Former
  // mentorship applicants carry List = "High-ticket mentorship" in Other info.
  {
    id: "dial_free_course",
    label: "Past leads",
    group: "dial",
    description: "Older free-course leads and past high-ticket mentorship applicants.",
  },
] as const;

export type SourceId = (typeof SOURCES)[number]["id"];

export const SOURCE_IDS = SOURCES.map((s) => s.id) as readonly SourceId[];

// What a team member is allowed to see. `applications` = the live free-course
// opt-ins; `dial` = the hand-filled lists of past leads. The owner sets these
// per person on the Team tab; the owner always has both.
// `customers` = the ⭐ Customers tab (owner, Dec 16 2026; on by default).
export type Access = { applications: boolean; dial: boolean; customers: boolean };

export const FULL_ACCESS: Access = { applications: true, dial: true, customers: true };

export function canAccess(access: Access, source: SourceId) {
  const group = SOURCES.find((s) => s.id === source)!.group;
  return access[group];
}

// The live opt-in lists (organic and ads). They fill themselves from the
// website, show newest first, and re-opt-ins go back to To dial.
export const OPT_IN_SOURCES = ["free_course_application", "ad_free_course_application"] as const;

export function isOptInSource(source: SourceId) {
  return (OPT_IN_SOURCES as readonly string[]).includes(source);
}

export function isSourceId(value: unknown): value is SourceId {
  return typeof value === "string" && SOURCE_IDS.includes(value as SourceId);
}

// `answered` drives the dashboard's answer rate: a lead in one of these
// columns picked up the phone. "new" means not dialed yet.
export const STATUSES = [
  { id: "new", label: "To dial", answered: false, hint: "Not called yet" },
  // Three tries before a lead is given up on (moved by hand to Not
  // interested after No answer 3). "no_answer" keeps its id so existing
  // leads and history stay in the first column.
  {
    id: "no_answer",
    label: "No answer 1",
    answered: false,
    hint: "Missed the 1st call, call again",
  },
  {
    id: "no_answer_2",
    label: "No answer 2",
    answered: false,
    hint: "Missed the 2nd call, call again",
  },
  {
    id: "no_answer_3",
    label: "No answer 3",
    answered: false,
    hint: "Missed the 3rd call, move to Not interested",
  },
  {
    id: "callback",
    label: "Callback",
    answered: true,
    hint: "Picked up, asked for a call back",
  },
  {
    id: "appointment",
    label: "Appointment scheduled",
    answered: true,
    hint: "Booked a time to talk",
  },
  {
    id: "no_show",
    label: "No-show",
    answered: true,
    hint: "Booked a call but didn't show up",
  },
  {
    id: "not_interested",
    label: "Not interested",
    answered: true,
    hint: "Picked up and passed for now",
  },
  { id: "closed", label: "Closed", answered: true, hint: "Signed up" },
  {
    id: "do_not_call",
    label: "Do not call",
    answered: true,
    hint: "Never dial again",
  },
] as const;

export type StatusId = (typeof STATUSES)[number]["id"];

// Statuses that keep a time: the booked call, or when to call back.
export const TIMED_STATUSES: readonly StatusId[] = ["appointment", "callback"];

// What a close is worth to Maddox, by plan. Every close needs a plan and a
// screenshot of the successful payment.
// Ids are stored on each close, so they stay "monthly" / "yearly" even
// though the plans' names changed (owner, Nov 12 2026): "yearly" is Base44's
// Starter Yearly plan, "builder_yearly" the Builder Yearly plan added then.
// Amounts apply to NEW closes; each lead keeps the close_amount saved when it
// closed. Builder Monthly was $225 until Nov 28 2026 (owner).
export const CLOSE_PLANS = [
  { id: "monthly", label: "Builder Monthly", amount: 250 },
  { id: "yearly", label: "Starter Yearly", amount: 250 },
  { id: "builder_yearly", label: "Builder Yearly", amount: 475 },
] as const;
export type ClosePlan = (typeof CLOSE_PLANS)[number]["id"];
export function isClosePlan(value: unknown): value is ClosePlan {
  return CLOSE_PLANS.some((p) => p.id === value);
}
export const planLabel = (plan: string | null) =>
  CLOSE_PLANS.find((p) => p.id === plan)?.label ?? "Plan not recorded";

// Split of a number of closes by plan. `unknown` = closed before plans were
// recorded.
export type CloseSplit = { total: number; monthly: number; yearly: number; builderYearly: number; unknown: number };

export const STATUS_IDS = STATUSES.map((s) => s.id) as readonly StatusId[];

export const ANSWERED_STATUS_IDS = STATUSES.filter((s) => s.answered).map(
  (s) => s.id
) as readonly StatusId[];

export function isStatusId(value: unknown): value is StatusId {
  return typeof value === "string" && STATUS_IDS.includes(value as StatusId);
}

export type Lead = {
  id: string;
  source: SourceId;
  name: string;
  phone: string;
  phoneE164: string | null;
  email: string;
  extra: Record<string, string>;
  status: StatusId;
  notes: string;
  // Set only while the lead is in "Appointment scheduled" (the booked call)
  // or "Callback" (when to call back): the moment and the time zone it was set in (an IANA name like
  // "America/New_York"), so it can be shown the way it was agreed.
  appointmentAt: string | null;
  appointmentTz: string | null;
  // Optional link to a recording of the closing call, added on closed leads.
  recordingUrl: string | null;
  // First call or first move out of To dial (speed to lead). null = waiting.
  firstContactAt: string | null;
  // Free course applications: how many times they've opted in, and when the
  // latest one was (= createdAt for a first opt-in).
  optInCount: number;
  lastOptInAt: string;
  // Where an opt-in came from: utm_source / utm_campaign / utm_content (the
  // ad) etc. and the landing page. Browser ids and IP stay on the server.
  attribution: Record<string, string>;
  callCount: number;
  lastCalledAt: string | null;
  // Set while the lead is Closed: the plan, what it's worth, when and by
  // whom, and whether a payment screenshot is on file.
  closePlan: ClosePlan | null;
  closeAmount: number | null;
  closedAt: string | null;
  closedByName: string | null;
  hasPaymentProof: boolean;
  // Who is working the lead ("owner" or a team member's id). Set by their
  // first call or by Claim; null = nobody yet.
  claimedById: string | null;
  claimedByName: string | null;
  claimedAt: string | null;
  // The lead called our Twilio number back and nobody answered. Cleared when
  // someone calls them or answers their next call. hasVoicemail = they left one.
  missedCallAt: string | null;
  hasVoicemail: boolean;
  // A teammate is calling ("dialing") or talking to ("live") this lead right
  // now. since = when it started ringing / was picked up.
  liveCall: LiveCall | null;
  // Number blocked: no calls in or out. blockedByName = who blocked it.
  blockedAt: string | null;
  blockedByName: string | null;
  // The affiliate whose link brought this lead in (organic opt-ins only).
  affiliateName: string | null;
  // Customers board (upsells after the Base44 sale): the column, when it
  // moves itself to Check-in next (7 days after the sale, or 14 days after
  // Not interested), and when it last changed column. null = not a customer.
  customerStatus: CustomerStatusId | null;
  customerNextAt: string | null;
  customerMovedAt: string | null;
  // Strategy call time, set when moved to Mid- or High-ticket call booked.
  customerCallAt: string | null;
  customerCallTz: string | null;
  // Set when moved to No-show from a booked call: which call they missed.
  customerNoShowFrom: "mid_call" | "high_call" | null;
  // Mid/high-ticket close: total price, cash collected, how payments split.
  customerClosePrice: number | null;
  customerCashCollected: number | null;
  customerPaymentSplit: string | null;
  // Answers from the 7-day check-in call (CHECKIN_NOTE_FIELDS keys), so
  // whoever runs the strategy call has them.
  customerNotes: Record<string, string>;
  // 🤖 AI notes overview (answers to every check-in question + extras).
  customerAiOverview: { answers: Record<string, string>; extras: string[]; summary: string; at: string } | null;
  createdAt: string;
  updatedAt: string;
};

// Customers board (owner, Nov 24 2026). A lead lands in "Closed · Base44"
// when it's closed; 7 days later it moves itself to Check-in (Slack + Discord
// ping) so a closer calls to upsell the mid- or high-ticket program. Not
// interested comes back to Check-in 14 days later.
export const CUSTOMER_STATUSES = [
  { id: "base44", label: "Closed · Base44", hint: "Bought Base44. Check-in in 7 days" },
  { id: "checkin", label: "Check-in", hint: "Call now: 7-day check-in script" },
  { id: "no_answer", label: "No answer", hint: "Called, didn't pick up. Try again" },
  { id: "mid_call", label: "Mid-ticket call booked", hint: "Strategy call booked, mid-ticket fit" },
  { id: "high_call", label: "High-ticket call booked", hint: "Strategy call booked, high-ticket fit" },
  // Owner, Dec 16 2026: missed their strategy call. Cards show which call
  // they were booked for (customerNoShowFrom).
  { id: "no_show", label: "No-show", hint: "Missed their strategy call. Rebook them" },
  { id: "mid_closed", label: "Mid-ticket closed", hint: "Bought group coaching" },
  { id: "high_closed", label: "High-ticket closed", hint: "Bought 1-on-1 mentorship" },
  { id: "not_interested", label: "Not interested", hint: "Back to Check-in in 14 days" },
] as const;
export type CustomerStatusId = (typeof CUSTOMER_STATUSES)[number]["id"];
// Moving a customer into one of these needs the call's date and time
// (owner, Dec 16 2026).
export const CUSTOMER_CALL_STATUSES: readonly string[] = ["mid_call", "high_call"];
export const needsCallTime = (id: string) => CUSTOMER_CALL_STATUSES.includes(id);
// Moving into these needs the amount it closed for (owner, Dec 16 2026).
export const needsCloseAmount = (id: string) => id === "mid_closed" || id === "high_closed";
export function isCustomerStatus(value: unknown): value is CustomerStatusId {
  return CUSTOMER_STATUSES.some((s) => s.id === value);
}
// Check-in notes on a customer's lead card, in the order the check-in script
// asks them (owner, Nov 24 2026).
export const CHECKIN_NOTE_FIELDS = [
  { id: "progress", label: "What they've done so far", placeholder: "Went through the course? Built anything? Posted? Made a sale?" },
  { id: "stuck", label: "Why no results yet (biggest reason)", placeholder: "Time, what to build, getting buyers, staying consistent…" },
  { id: "goal", label: "Their goal and why it matters", placeholder: "Their own words" },
  { id: "if_nothing_changes", label: "If nothing changes in a month", placeholder: "What they said" },
  { id: "hours", label: "Hours per week they can put in", placeholder: "e.g. 10" },
  { id: "income", label: "Job / income", placeholder: "Working? Roughly how much a month?" },
  { id: "investing", label: "Open to investing in help?", placeholder: "Yes / maybe / no, and what they said" },
  { id: "format", label: "1-on-1 or group?", placeholder: "What they'd prefer" },
  { id: "fit", label: "Fit", placeholder: "High ticket or mid ticket, and why" },
  { id: "meet", label: "Strategy call (Google Meet)", placeholder: "Day, time and time zone" },
  { id: "other", label: "Anything else", placeholder: "Objections, parents involved, anything useful for the call" },
] as const;
export const CHECKIN_NOTE_IDS: readonly string[] = CHECKIN_NOTE_FIELDS.map((f) => f.id);

export const customerStatusLabel = (id: string | undefined) =>
  CUSTOMER_STATUSES.find((s) => s.id === id)?.label ?? id ?? "";

// Who made a change: "owner", a team member's account id, or "website" /
// "webhook" for leads that arrived on their own.
export type Actor = { id: string; name: string };

export type LeadEvent = {
  id: number;
  type: "status" | "call" | "created" | "appointment" | "reoptin" | "claim" | "close" | "inbound" | "block" | "customer" | "note";
  // For calls: callSid and, once added, notes.
  data: Record<string, string>;
  actorName: string | null;
  createdAt: string;
};

export type LeaderboardRow = {
  actorId: string;
  name: string;
  dials: number;
  leadsCalled: number;
  answered: number;
  answerRate: number | null;
  // Leads they moved to Appointment scheduled during the range, and how
  // those calls went: no-shows, and showed ÷ (booked − still upcoming).
  booked: number;
  noShows: number;
  showRate: number | null;
  // Leads they closed during the range (still Closed), by plan.
  closes: number;
  monthly: number;
  yearly: number;
  builderYearly: number;
  // Leads they claimed during the range, how many of those are closed now,
  // and closed ÷ claimed.
  claimed: number;
  claimedClosed: number;
  closeRate: number | null;
  // Speed to lead: average time from opt-in to their first call, over the
  // opt-ins (during the range) they were first to reach. null = none yet.
  avgSpeedSeconds: number | null;
  speedLeads: number;
};

// Whole-team numbers for the range, shown to everyone on the Dashboard.
export type Revenue = {
  total: number;
  closes: CloseSplit;
  monthlyAmount: number;
  yearlyAmount: number;
  builderYearlyAmount: number;
  // What closers earned in the same time frame (commissions, bounties, bonuses
  // and adjustments, paid out yet or not) and what's left after it.
  // Only what the owner keeps from Mad Media partners' sales, after the
  // partner's commission (owner, Nov 29 2026). Part of both `total` and `profit`.
  closesTotal: number; // cash from closes only
  // Mid/high-ticket cash collected on the Customers board (by when the
  // customer was moved to Mid/High-ticket closed; owner, Dec 16 2026). Part
  // of `total` and `profit`; the closer's % of it is in `closerPay`.
  ticket: { cash: number; price: number; mid: number; high: number; midCount: number; highCount: number };
  partnerProfit: number;
  partners: { id: string; name: string; sales: number; reversals: number; revenue: number; pay: number; profit: number }[];
  closerPay: number;
  adjustments: number; // part of closerPay that isn't tied to a close
  profit: number;
  // Closers with closes in the time frame but no commission rate set: their
  // commission counts as $0, so profit reads too high.
  noRate: { name: string; closes: number }[];
  byCloser: { name: string; closes: CloseSplit; amount: number; pay: number }[];
  bySource: { source: SourceId; label: string; closes: CloseSplit; amount: number; pay: number }[];
};

export type TeamSummary = {
  optIns: number | null; // null when this person can't see the opt-ins
  dials: number;
  leadsCalled: number;
  answered: number;
  answerRate: number | null; // picked up ÷ leads called
  booked: number;
  noShows: number;
  showRate: number | null; // showed ÷ booked calls that already happened
  closes: CloseSplit;
  bookRate: number | null; // booked ÷ leads that picked up
  // Leads someone talked to during the range (called or moved, and now in
  // a picked-up column). Close rate = closes ÷ these.
  talked: number;
  closeRate: number | null;
  // Opt-ins that came in during the range and are now closed, and that as a
  // share of those opt-ins. null when this person can't see the opt-ins.
  optInClosed: number | null;
  optInCloseRate: number | null;
  // Closes that had a booked call first, and those closed without one
  // (e.g. on the first call). Booked close rate = fromBooked ÷ booked
  // calls that already happened.
  closesFromBooked: number;
  closesDirect: number;
  bookedCloseRate: number | null;
  avgFirstContactSeconds: number | null;
  within5Rate: number | null;
  waiting: number | null; // opt-ins in the range nobody has called yet
};

// Time frames the dashboard can switch between.
export const STAT_RANGES = [
  { id: "1d", label: "1 day", days: 1 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "3 months", days: 90 },
  { id: "180d", label: "6 months", days: 180 },
  { id: "365d", label: "1 year", days: 365 },
  { id: "all", label: "Lifetime", days: null },
  // Dates picked by hand (sent as from / to, see parseWindow).
  { id: "custom", label: "Custom", days: null },
] as const;

export type StatRange = (typeof STAT_RANGES)[number]["id"];

export function isStatRange(value: unknown): value is StatRange {
  return STAT_RANGES.some((r) => r.id === value);
}

// A `from` / `to` query value as a clean ISO time, or null if missing or
// not a date. The result only ever holds Date#toISOString characters.
export function parseWindowTime(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export type FunnelNumbers = {
  dialed: number;
  answered: number;
  closed: number;
  // null until something has been dialed (or, for opt-ins, came in).
  answerRate: number | null;
  conversionRate: number | null;
};

export type OptInChannel = FunnelNumbers & {
  source: SourceId;
  label: string;
  // Opt-ins that came in during the range.
  total: number;
  // Unique visitors to that funnel's landing page during the range, and
  // opt-ins ÷ visitors. null before page tracking has any visits.
  visitors: number | null;
  optInRate: number | null;
  // Of these opt-ins: booked a call (Appointment scheduled, or already
  // Closed) and booked ÷ opt-ins.
  booked: number;
  bookRate: number | null;
  // Speed to lead for opt-ins in the range.
  contacted: number;
  within5: number; // contacted within 5 minutes of opting in
  waiting: number; // not contacted yet
  avgFirstContactSeconds: number | null;
  medianFirstContactSeconds: number | null;
};

export type FunnelStep = { step: string; label: string; visitors: number };

export type CampaignRow = {
  source: string; // utm_source: meta, tiktok, youtube…
  campaign: string;
  ad: string;
  optIns: number;
  booked: number;
  closed: number;
  revenue: number;
};

export type Stats = {
  range: StatRange;
  team: TeamSummary;
  // Calls and closes per team member during the range (lists this viewer
  // can see only).
  leaderboard: LeaderboardRow[];
  // Callbacks with a time, due today or overdue (any list this person sees).
  callbacks: Lead[];
  // Everything below is the owner's Analytics tab (null for team members).
  // Cash collected from closes during the range.
  revenue: Revenue | null;
  // Free course opt-ins, organic and ads side by side: the opt-ins that came
  // in during the range and what has happened to them since. null when this
  // person can't see the opt-ins.
  optIns: { channels: OptInChannel[]; total: OptInChannel } | null;
  // Ad funnel drop-off: unique visitors reaching each step during the range.
  adFunnel: FunnelStep[] | null;
  // Ad opt-ins by platform / campaign / ad (utm_source / utm_campaign / utm_content).
  campaigns: CampaignRow[] | null;
  // Owner only: organic opt-ins by the app they opted in from, read from the
  // browser's in-app signature (TikTok, Instagram…). null for team members.
  organicByApp?: { app: string; optIns: number; booked: number; closed: number }[] | null;
  // The hand-filled dial lists: calling activity during the range.
  // null when this person can't see the dial lists.
  dial:
    | (FunnelNumbers & {
        leadsInLists: number;
        toDial: number;
        bySource: ({
          source: SourceId;
          total: number;
          toDial: number;
        } & FunnelNumbers)[];
      })
    | null;
};

// Page-tracking steps of each funnel, in order (see /api/track).
export const FUNNEL_STEPS = {
  ads: [
    { step: "view", label: "Landed on the quiz page" },
    { step: "quiz_start", label: "Started the quiz" },
    { step: "quiz_done", label: "Finished the quiz" },
    { step: "vsl_view", label: "Opened the video page" },
    { step: "vsl_unlocked", label: "Watched until the button unlocked" },
    { step: "form_open", label: "Opened the opt-in form" },
    { step: "optin", label: "Opted in" },
  ],
  organic: [
    { step: "view", label: "Landed on the free course page" },
    { step: "form_open", label: "Opened the opt-in form" },
    { step: "optin", label: "Opted in" },
  ],
} as const;

export type FunnelId = keyof typeof FUNNEL_STEPS;

export function isTrackedStep(funnel: unknown, step: unknown): funnel is FunnelId {
  return (
    (funnel === "ads" || funnel === "organic") &&
    FUNNEL_STEPS[funnel].some((s) => s.step === step)
  );
}

// The confirmation page promises a call within 5 minutes.
export const SPEED_TO_LEAD_SECONDS = 5 * 60;

// "45s", "4m 12s", "2h 05m", "3d 4h"
export function formatDuration(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export const APPOINTMENT_STATUS: StatusId = "appointment";

// Time zones offered when booking an appointment. "Your time zone" (the
// computer's own) is added on top by the booking dialog.
export const TIME_ZONES = [
  { id: "America/New_York", label: "Eastern (New York)" },
  { id: "America/Chicago", label: "Central (Chicago)" },
  { id: "America/Denver", label: "Mountain (Denver)" },
  { id: "America/Phoenix", label: "Arizona (Phoenix)" },
  { id: "America/Los_Angeles", label: "Pacific (Los Angeles)" },
  { id: "America/Anchorage", label: "Alaska" },
  { id: "Pacific/Honolulu", label: "Hawaii" },
  { id: "Europe/London", label: "UK (London)" },
  { id: "Europe/Paris", label: "Central Europe (Paris)" },
  { id: "Africa/Lagos", label: "West Africa (Lagos)" },
  { id: "Africa/Johannesburg", label: "South Africa" },
  { id: "Asia/Dubai", label: "Gulf (Dubai)" },
  { id: "Asia/Kolkata", label: "India" },
  { id: "Asia/Manila", label: "Philippines (Manila)" },
  { id: "Australia/Sydney", label: "Australia (Sydney)" },
];

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

// Turns a wall-clock date and time in a given time zone ("2026-10-21",
// "15:00", "America/New_York") into the exact moment, handling daylight
// saving. Returns null for anything that isn't a real date/time.
export function zonedTimeToIso(
  date: string,
  time: string,
  timeZone: string
): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  // Some browsers send seconds too ("15:30:00").
  const t = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(time.trim());
  if (!d || !t || !isTimeZone(timeZone)) return null;
  const [y, mo, da, h, mi] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  const wall = Date.UTC(y, mo - 1, da, h, mi);
  if (Number.isNaN(wall) || h > 23 || mi > 59) return null;

  // How far the zone is from UTC at a given moment, in milliseconds.
  const offsetAt = (instant: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .formatToParts(new Date(instant))
        .map((p) => [p.type, p.value])
    );
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute)
    );
    return asUtc - instant;
  };

  let instant = wall - offsetAt(wall);
  instant = wall - offsetAt(instant);
  return new Date(instant).toISOString();
}

// "Tue, Oct 21, 3:00 PM EDT", shown in the time zone it was booked in.
export function formatAppointment(iso: string, timeZone: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone ?? undefined,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
}

// Spreadsheet exports often prefix numbers with an apostrophe ('+1555…) to
// force them to text. Strip that and stray quotes before storing or dialing.
export function cleanPhone(raw: string): string {
  return raw.trim().replace(/^['"`\s]+|['"`\s]+$/g, "");
}

// Turns whatever was typed into the +1XXXXXXXXXX form Twilio needs. Assumes
// US/Canada for bare 10-digit numbers. Returns null when it can't be dialed.
export function toE164(raw: string): string | null {
  const trimmed = cleanPhone(raw);
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export type ContactField = "name" | "first" | "last" | "phone" | "email";

// Decides which contact field a column header or form question holds, so
// "What Is your Number?" and "What's the best email to reach you at?" are
// recognized as well as plain "phone" and "email". Returns null for anything
// else, which is kept as extra info.
export function classifyField(header: string): ContactField | null {
  const key = header.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (/e ?mail/.test(key)) return "email";
  if (/phone|mobile|\bcell\b|whatsapp|\btel\b/.test(key)) return "phone";
  if (/\bnumber\b/.test(key) && !/number of|order|account|id\b/.test(key)) {
    return "phone";
  }
  if (/^first( name)?$|\bfirst name\b/.test(key)) return "first";
  if (/^last( name)?$|\b(last name|surname)\b/.test(key)) return "last";
  if (/^(full )?name$|\bfull name\b|\byour name\b/.test(key)) return "name";
  return null;
}

// ---------------------------------------------------------------------------
// Commissions, bounties and bonuses (owner sets them; see lib/crm/pay.ts).

// Which closes a bounty or bonus rule counts.
export const PAY_PLANS = [
  { id: "yearly", label: "Starter Yearly" },
  { id: "builder_yearly", label: "Builder Yearly" },
  { id: "monthly", label: "Builder Monthly" },
  { id: "any", label: "Any plan" },
] as const;
export type PayPlan = (typeof PAY_PLANS)[number]["id"];
export const isPayPlan = (v: unknown): v is PayPlan => PAY_PLANS.some((p) => p.id === v);
// "Starter Yearly close" / "Builder Monthly close" / "close"
export const payPlanNoun = (plan: PayPlan) =>
  plan === "any" ? "close" : `${PAY_PLANS.find((p) => p.id === plan)?.label ?? plan} close`;

// replace = each counted close pays the bounty amount instead of the normal
// commission; extra = the bounty amount is paid on top of it.
export type BountyMode = "replace" | "extra";

// What everyone on the team sees about a bounty.
export type Bounty = {
  id: string;
  title: string;
  description: string;
  plan: PayPlan;
  target: number;
  amount: number;
  mode: BountyMode;
  startsAt: string;
  endsAt: string | null; // optional deadline
  endedAt: string | null; // ended early by the owner
  createdAt: string;
  // live | done (all spots filled) | ended (deadline passed or ended early)
  state: "live" | "done" | "ended";
  // Closes that took a spot, in order.
  claims: { name: string; closedAt: string }[];
};

export type BonusRule = {
  id: string;
  name: string;
  plan: PayPlan;
  everyN: number;
  amount: number;
  startsAt: string;
  endedAt: string | null;
};

// $ per close by plan. builderYearly defaults to $100 (owner, Nov 12 2026).
export type CommissionRate = { monthly: number; yearly: number; builderYearly: number };

// One line of what a team member earned (or was paid).
export type PayLine = {
  kind: "close" | "bounty" | "bonus" | "adjustment" | "payout";
  userId: string;
  amount: number;
  at: string;
  label: string;
  leadId: string | null;
  entryId: string | null; // manual lines: so the owner can remove them
};

export type PayMemberRow = {
  userId: string;
  name: string;
  status: string;
  rate: CommissionRate;
  // Activity in the range (from the lead history).
  dials: number;
  leadsCalled: number;
  statusChanges: number;
  booked: number;
  claimed: number;
  lastActiveAt: string | null;
  // Closes in the range that are still Closed.
  monthly: number;
  yearly: number;
  builderYearly: number;
  // Earnings in the range.
  base: number;
  bounty: number;
  bonus: number;
  adjustments: number;
  earned: number;
  paidInRange: number;
  // All time: everything earned minus everything paid out.
  owed: number;
};

export type PayReport = {
  from: string | null;
  to: string;
  members: PayMemberRow[];
  lines: PayLine[];
  rules: BonusRule[];
  totals: { earned: number; paid: number; owed: number };
};

export type ActivityItem = {
  id: number;
  type: string;
  data: Record<string, string>;
  leadId: string;
  leadName: string;
  source: SourceId;
  createdAt: string;
};

export type LiveCall = { byId: string; byName: string; state: "dialing" | "live"; since: string };

// Someone else is on the phone with this lead, so it shouldn't be moved.
export function busyWithSomeoneElse(lead: Pick<Lead, "liveCall">, actorId: string) {
  return lead.liveCall !== null && lead.liveCall.byId !== actorId;
}

// Ads opt-in form question (answer "Yes" / "No", saved in lead.extra).
// Kept as the storage key even though the form now asks "We'll give you a
// quick call to get you set up with everything. Is that okay?" (owner, Nov 22
// 2026), so older and newer answers stay together.
export const CALL_QUESTION = "Can we call you in the next 5 minutes?";

// Owner, Nov 27 2026: only ad-funnel opt-ins aged 18+ who have a job are
// reported to Meta/TikTok as a Lead (the ads were bringing in mostly kids under
// the Nov 24 "any 16+" rule). Everyone is still saved and called; the rest just
// aren't reported. Job = "Right now" answer below.
const ADULT_AGES = ["18 - 24", "25 - 34", "35+"];
const HAS_JOB = ["Working a job I don't love", "In school + working a job"];

export function qualifiesForAds(answers: Record<string, string> | undefined) {
  return ADULT_AGES.includes(answers?.["Age"] ?? "") && HAS_JOB.includes(answers?.["Right now"] ?? "");
}

// 16-17: still reported, but with no email/phone attached (minor's data).
export function isMinor(answers: Record<string, string> | undefined) {
  const age = answers?.["Age"];
  return age === "16 - 17" || age === "Under 16" || age === "Under 18";
}
