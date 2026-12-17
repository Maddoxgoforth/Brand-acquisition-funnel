import "server-only";

import OpenAI, { toFile } from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";

import { CHECKIN_NOTE_FIELDS } from "./constants";
import { query } from "./db";

// AI call review (owner, Dec 16 2026). For a recorded CRM call: transcribe
// the Twilio recording with OpenAI, then grade it against what the call is
// for, and save the result on the call event (data.review, a JSON string;
// data.transcript). Check-in calls with a customer also fill in any empty
// check-in notes. Runs on its own for every recorded call of a minute or
// more (recording webhook), or on demand from the call's "AI review" button.
//
// Env: OPENAI_API_KEY (required); CALL_REVIEW_MODEL (default gpt-4o-mini);
// CALL_TRANSCRIBE_MODEL (default gpt-4o-mini-transcribe, falls back to
// whisper-1).

export const AUTO_REVIEW_MIN_SECONDS = 60;

const CHECKIN_IDS: string[] = CHECKIN_NOTE_FIELDS.map((f) => f.id);

const ReviewSchema = z.object({
  summary: z.string(),
  score: z.number().int().min(1).max(10),
  outcome: z.string(),
  wentWell: z.array(z.string()).max(5),
  improve: z.array(z.string()).max(5),
  objections: z.array(z.string()).max(6),
  nextStep: z.string(),
  checkin: z.object(Object.fromEntries(CHECKIN_IDS.map((id) => [id, z.string()])) as Record<string, z.ZodString>),
});

export type CallReview = z.infer<typeof ReviewSchema> & { model: string; at: string };

// Opt-in calls are NOT closing calls (owner, Dec 16 2026): the phone call
// sets them up and moves them onto a FaceTime / Google Meet right then,
// where the tools get set up and bought.
const SALES_CALL = `This is the first phone call from Maddox's team to a lead who just opted in for Maddox's free course (how to sell digital products using AI tools, built with Base44). This call is NOT meant to close or sell. Its goal is to: get them set up and in detail on where they are; get them in pain (what's not working, what it's costing them, why now); get them committed; and move them onto a FaceTime or Google Meet call right then (preferably immediately, otherwise at a set time very soon), where the closer walks them through setting up the tools and they actually purchase (Base44 through the team's link).
Grade the closer on: a confident, fast opener and confirming why they opted in; real discovery (age, job/income, goals, why they want this, what they've tried); digging into pain and the cost of staying where they are; getting a clear commitment from them; building enough value in the course and Maddox's results that they want to continue; and, most of all, getting them onto a FaceTime/Google Meet right away (or locked in at a specific time). Pitching hard or trying to close on this phone call is a mistake; don't reward it. Handling objections to hopping on the FaceTime/Meet (busy, parents, "send me info") without folding matters a lot.`;

// Check-in calls book the closing call; they don't pitch (owner, Dec 16 2026).
const CHECKIN_CALL = `This is a 7-day check-in call from Maddox's team to a customer who bought Base44 through the team about a week ago. The whole goal is to book them on an actual Google Meet closing call (the strategy call for the mid-ticket group coaching, 2 group calls a week, or the high-ticket 1-on-1 mentorship), where a closer will show them how the team can help. This call does not pitch the program.
To get there the closer must: find out what they've done so far; really dig into the pain of why they haven't gotten results or haven't even started (time, not knowing what to build, no buyers, no consistency, no accountability); make them feel it, until they realize on their own "I'm not going to make this work by myself, I need help, I need someone to hold me accountable"; confirm they're interested in getting extra help (and open to investing in it); then book the Google Meet with a specific day and time.
Grade the closer on: rapport; depth of the pain discovery (not surface-level); whether the customer themselves said they need help/accountability; confirming interest in extra help; getting hours per week, income and goal; and above all booking the Google Meet at a specific time. Pitching or explaining the program in detail on this call is a mistake; don't reward it.`;

function openai() {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY isn't set, so calls can't be reviewed.");
  return new OpenAI({ apiKey: key });
}

async function downloadRecording(recordingSid: string): Promise<Buffer> {
  const account = process.env.TWILIO_ACCOUNT_SID ?? "";
  const auth = Buffer.from(`${account}:${process.env.TWILIO_AUTH_TOKEN ?? ""}`).toString("base64");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${account}/Recordings/${recordingSid}.mp3`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!res.ok) throw new Error(`Couldn't download the recording (Twilio ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function transcribe(client: OpenAI, audio: Buffer): Promise<string> {
  const models = [process.env.CALL_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe", "whisper-1"];
  let last: unknown = null;
  for (const model of [...new Set(models)]) {
    try {
      const out = await client.audio.transcriptions.create({ file: await toFile(audio, "call.mp3"), model });
      return (out as { text?: string }).text ?? "";
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("Transcription failed");
}

type CallRow = {
  id: string | number;
  lead_id: string;
  data: Record<string, unknown> | string;
  actor_name: string | null;
  lead_name: string;
  cust_status: string | null;
  cust_notes: Record<string, string> | string | null;
};

// Reviews one call. Returns the review, or throws with a message to show.
// `force` re-runs a call that already has one.
export async function reviewCall(eventId: number, force = false): Promise<CallReview> {
  // Claim it so the webhook and a button click don't both pay for it.
  const claimed = await query<CallRow>(
    `UPDATE crm_events e SET data = e.data || jsonb_build_object('reviewStatus', 'working', 'reviewStartedAt', now()::text)
     FROM crm_leads l
     WHERE e.id = $1 AND e.type = 'call' AND l.id = e.lead_id AND e.data ? 'recordingSid'
       AND ($2 OR NOT e.data ? 'review')
       AND (coalesce(e.data->>'reviewStatus', '') <> 'working'
            OR (e.data->>'reviewStartedAt')::timestamptz < now() - interval '5 minutes')
     RETURNING e.id, e.lead_id, e.data, e.actor_name, l.name AS lead_name, l.cust_status, l.cust_notes`,
    [eventId, force]
  );
  const call = claimed[0];
  if (!call) throw new Error("This call has no recording, or it's already being reviewed.");
  const data = typeof call.data === "string" ? JSON.parse(call.data) : call.data;
  try {
    const client = openai();
    const transcript = (await transcribe(client, await downloadRecording(String(data.recordingSid)))).trim();
    if (transcript.length < 20) throw new Error("The recording has almost no talking in it.");
    const checkin = Boolean(call.cust_status);
    const model = process.env.CALL_REVIEW_MODEL || "gpt-4o-mini";
    const response = await client.responses.parse({
      model,
      input: [
        {
          role: "system",
          content: `You review recorded phone calls for a small sales team and coach the closer. ${checkin ? CHECKIN_CALL : SALES_CALL}
The transcript has both sides mixed together with no speaker labels; work out who is who (the closer is the one who called, from Maddox's team${call.actor_name ? `, named ${call.actor_name}` : ""}; the other person is ${call.lead_name || "the lead"}).
Be specific and honest, quote short phrases when useful, and keep every point to one short sentence. Score 1-10 (5 = average, 8+ = strong). "outcome" is what actually happened (e.g. "Moved to FaceTime right away", "Strategy call booked on Google Meet Friday 2 PM", "Google Meet booked for Thursday 4 PM", "Signed up for Starter Yearly", "Voicemail", "Not interested: no money"). If the call is a voicemail or nobody really talked, say so and give score 1 with empty lists.
"checkin": ${checkin ? "what the customer said for each field, in a few words, or an empty string if it didn't come up" : "leave every field as an empty string"}.`,
        },
        { role: "user", content: transcript.slice(0, 60000) },
      ],
      text: { format: zodTextFormat(ReviewSchema, "call_review") },
    });
    const parsed = response.output_parsed;
    if (!parsed) throw new Error("The AI didn't return a review.");
    const review: CallReview = { ...parsed, model, at: new Date().toISOString() };
    await query(
      `UPDATE crm_events SET data = (data - 'reviewStatus' - 'reviewError' - 'reviewStartedAt')
         || jsonb_build_object('review', $2::text, 'transcript', $3::text)
       WHERE id = $1`,
      [eventId, JSON.stringify(review), transcript.slice(0, 20000)]
    );
    if (checkin) await fillCheckinNotes(call, review);
    return review;
  } catch (e) {
    const message = e instanceof Error ? e.message : "Review failed";
    await query(
      `UPDATE crm_events SET data = (data - 'reviewStatus' - 'reviewStartedAt') || jsonb_build_object('reviewError', $2::text) WHERE id = $1`,
      [eventId, message.slice(0, 300)]
    ).catch(() => {});
    throw e;
  }
}

// Only fills check-in notes that are still empty, so nothing typed by hand
// is ever overwritten.
async function fillCheckinNotes(call: CallRow, review: CallReview) {
  const current = (typeof call.cust_notes === "string" ? JSON.parse(call.cust_notes) : call.cust_notes) ?? {};
  const add: Record<string, string> = {};
  for (const id of CHECKIN_IDS) {
    const v = (review.checkin[id] ?? "").trim();
    if (v && !(current[id] ?? "").trim()) add[id] = `${v} (AI, from the call)`.slice(0, 4000);
  }
  if (!Object.keys(add).length) return;
  await query(
    `UPDATE crm_leads SET cust_notes = $2::jsonb || coalesce(cust_notes, '{}'::jsonb), updated_at = now()
     WHERE id = $1 AND cust_status IS NOT NULL`,
    [call.lead_id, JSON.stringify(add)]
  );
}

// "✨ Fill with AI" on a customer's check-in notes (owner, Dec 16 2026).
// Reads the transcripts of this customer's recorded calls (newest 3; if none
// has been transcribed yet, reviews the newest recorded call first) and fills
// either one field (`field`, replacing what's there, since the closer asked)
// or every empty field (`field` = null). Returns the updated notes.
// Transcripts of a lead's newest recorded calls (up to `max`). If none has
// been transcribed yet, reviews (transcribes) the newest recorded one first.
async function leadTranscripts(leadId: string, max = 3) {
  const read = () =>
    query<{ transcript: string; at: string | Date }>(
      `SELECT data->>'transcript' AS transcript, created_at AS at FROM crm_events
       WHERE lead_id = $1 AND type = 'call' AND data ? 'transcript'
       ORDER BY created_at DESC LIMIT $2`,
      [leadId, max]
    );
  let calls = await read();
  if (!calls.length) {
    const recorded = await query<{ id: string | number }>(
      `SELECT id FROM crm_events WHERE lead_id = $1 AND type = 'call' AND data ? 'recordingSid'
         AND coalesce((data->>'recordingSeconds')::int, 0) >= 20
       ORDER BY created_at DESC LIMIT 1`,
      [leadId]
    );
    if (!recorded[0]) throw new Error("There's no recorded call with this customer yet.");
    await reviewCall(Number(recorded[0].id));
    calls = await read();
    if (!calls.length) throw new Error("Couldn't get a transcript of their call.");
  }
  return calls;
}

const joinTranscripts = (calls: { transcript: string; at: string | Date }[]) =>
  calls
    .map((c) => `Call on ${new Date(c.at).toISOString().slice(0, 10)}:\n${c.transcript}`)
    .join("\n\n---\n\n")
    .slice(0, 60000);

// 🤖 AI notes overview (owner, Dec 16 2026): one box above the closer's own
// check-in notes, with every check-in question answered from the customer's
// recorded calls plus any extra details worth knowing before the strategy
// call. Saved in crm_leads.cust_ai_overview; the closer's notes are untouched.
export type AiOverview = { answers: Record<string, string>; extras: string[]; summary: string; at: string };

export async function aiCheckinOverview(leadId: string): Promise<AiOverview> {
  const calls = await leadTranscripts(leadId);
  const lead = await query<{ name: string }>(`SELECT name FROM crm_leads WHERE id = $1 AND cust_status IS NOT NULL`, [leadId]);
  if (!lead[0]) throw new Error("This lead isn't on the Customers board.");
  const Schema = z.object({
    summary: z.string(),
    answers: z.object(Object.fromEntries(CHECKIN_IDS.map((id) => [id, z.string()])) as Record<string, z.ZodString>),
    extras: z.array(z.string()).max(8),
  });
  const response = await openai().responses.parse({
    model: process.env.CALL_REVIEW_MODEL || "gpt-4o-mini",
    input: [
      {
        role: "system",
        content: `You write call notes for a sales team from transcripts of their calls with a customer (${lead[0].name || "the customer"}), who bought Base44 through the team. A closer will read these before a Google Meet strategy call where they offer mid-ticket group coaching or high-ticket 1-on-1 mentorship. Transcripts have no speaker labels.
"summary": 1-2 sentences on where this person is at and how ready they are for help.
"answers": what the customer said for each question, in a few words or one short sentence, casual plain English; empty string if it never came up. Never make anything up.
${CHECKIN_NOTE_FIELDS.map((f) => `- ${f.id}: ${f.label}`).join("\n")}
"extras": other details that would help close them (pain points in their own words, objections, who else decides (parents, partner), money situation, deadlines, personal stuff they mentioned, best times to reach them). Short bullets. Empty list if nothing.`,
      },
      { role: "user", content: joinTranscripts(calls) },
    ],
    text: { format: zodTextFormat(Schema, "ai_overview") },
  });
  const parsed = response.output_parsed;
  if (!parsed) throw new Error("The AI didn't return notes.");
  const overview: AiOverview = { ...parsed, answers: parsed.answers as Record<string, string>, at: new Date().toISOString() };
  await query(`UPDATE crm_leads SET cust_ai_overview = $2::jsonb, updated_at = now() WHERE id = $1`, [
    leadId,
    JSON.stringify(overview),
  ]);
  return overview;
}

export async function aiCheckinNotes(leadId: string, field: string | null): Promise<Record<string, string>> {
  if (field && !CHECKIN_IDS.includes(field)) throw new Error("Unknown check-in question.");
  const calls = await leadTranscripts(leadId);
  const leadRows = await query<{ name: string; cust_notes: Record<string, string> | string | null }>(
    `SELECT name, cust_notes FROM crm_leads WHERE id = $1 AND cust_status IS NOT NULL`,
    [leadId]
  );
  if (!leadRows[0]) throw new Error("This lead isn't on the Customers board.");
  const current: Record<string, string> =
    (typeof leadRows[0].cust_notes === "string" ? JSON.parse(leadRows[0].cust_notes) : leadRows[0].cust_notes) ?? {};
  const wanted = field ? [field] : CHECKIN_IDS.filter((id) => !(current[id] ?? "").trim());
  if (!wanted.length) return current;

  const fields = CHECKIN_NOTE_FIELDS.filter((f) => wanted.includes(f.id));
  const Schema = z.object(Object.fromEntries(fields.map((f) => [f.id, z.string()])) as Record<string, z.ZodString>);
  const model = process.env.CALL_REVIEW_MODEL || "gpt-4o-mini";
  const response = await openai().responses.parse({
    model,
    input: [
      {
        role: "system",
        content: `You fill in check-in notes for a sales team from transcripts of their calls with a customer (${leadRows[0].name || "the customer"}), who bought Base44 through the team and is being checked in on. Transcripts have no speaker labels. For each field, write what the customer actually said, in a few words or one short sentence, in plain casual English. Use an empty string if it never came up. Never make anything up.
Fields:
${fields.map((f) => `- ${f.id}: ${f.label} (${f.placeholder})`).join("\n")}`,
      },
      {
        role: "user",
        content: joinTranscripts(calls),
      },
    ],
    text: { format: zodTextFormat(Schema, "checkin_notes") },
  });
  const out = (response.output_parsed ?? {}) as Record<string, string>;
  const add: Record<string, string> = {};
  for (const id of wanted) {
    const v = (out[id] ?? "").trim();
    if (v) add[id] = `${v} (AI, from the call)`.slice(0, 4000);
  }
  if (!Object.keys(add).length) {
    throw new Error(field ? "That didn't come up on their calls." : "None of the empty questions came up on their calls.");
  }
  const rows = await query<{ cust_notes: Record<string, string> | string }>(
    `UPDATE crm_leads SET cust_notes = coalesce(cust_notes, '{}'::jsonb) || $2::jsonb, updated_at = now()
     WHERE id = $1 AND cust_status IS NOT NULL RETURNING cust_notes`,
    [leadId, JSON.stringify(add)]
  );
  const saved = rows[0]?.cust_notes;
  return (typeof saved === "string" ? JSON.parse(saved) : saved) ?? { ...current, ...add };
}

// The call event a Twilio CallSid belongs to (for the recording webhook).
export async function callEventIdBySid(callSid: string): Promise<number | null> {
  const rows = await query<{ id: string | number }>(
    `SELECT id FROM crm_events WHERE type = 'call' AND data->>'callSid' = $1 ORDER BY id DESC LIMIT 1`,
    [callSid]
  );
  return rows[0] ? Number(rows[0].id) : null;
}
