// Voicemail never counts as an answer anywhere in the CRM (owner, Nov 29
// 2026). Twilio picks up the same way for a person and a voicemail, so a
// person is told apart by the call's recorded length and the first column the
// lead was moved to within 15 minutes after it:
//   No answer / No-show                 → voicemail
//   Callback / Appointment / Closed     → person
//   Not interested / Do not call        → person if 15+ sec (shorter = cleanup)
//   not moved                           → person if 30+ sec
// Any call of 3+ minutes is a person whatever the column (owner, Dec 10 2026:
// voicemails and call screeners don't run that long, and a rep sometimes files
// a real conversation under No answer).
// SQL for a "call" event with alias e.
const NEXT_MOVE = `(SELECT m.data->>'to' FROM crm_events m WHERE m.lead_id = e.lead_id AND m.type = 'status'
  AND m.created_at >= e.created_at AND m.created_at < e.created_at + interval '15 minutes'
  ORDER BY m.created_at LIMIT 1)`;
export const SURE_PERSON_SECONDS = 180;
export const PERSON_ANSWERED = `(coalesce((e.data->>'recordingSeconds')::int, 0) > 0 AND CASE
  WHEN (e.data->>'recordingSeconds')::int >= ${SURE_PERSON_SECONDS} THEN true
  WHEN ${NEXT_MOVE} IN ('no_answer', 'no_answer_2', 'no_answer_3', 'no_show') THEN false
  WHEN ${NEXT_MOVE} IN ('callback', 'appointment', 'closed') THEN true
  WHEN ${NEXT_MOVE} IN ('not_interested', 'do_not_call') THEN (e.data->>'recordingSeconds')::int >= 15
  ELSE (e.data->>'recordingSeconds')::int >= 30 END)`;

// Talk time is stricter (owner, Nov 30 2026: no voicemail or AI call screener).
// Those often run 30-59 seconds, so a call that short only counts when the
// lead was then moved to Callback / Appointment / Closed. 60+ seconds counts
// if PERSON_ANSWERED does. A screener running past a minute that isn't marked
// No answer can't be told apart without listening to it.
export const TALK_SECONDS = 30;
export const TALK_SURE_SECONDS = 60;
export const TALKED = `(${PERSON_ANSWERED} AND (e.data->>'recordingSeconds')::int >= ${TALK_SECONDS}
  AND ((e.data->>'recordingSeconds')::int >= ${TALK_SURE_SECONDS}
    OR coalesce(${NEXT_MOVE} IN ('callback', 'appointment', 'closed'), false)))`;

// Recordings cover whole days from here on. Leads last called before it
// (or never called in the CRM) can only be judged by their column.
const RECORDED_FROM = "2026-11-24 05:00:00+00";

// Has this lead (alias given) really been talked to? `ids` is the parameter
// with ANSWERED_STATUS_IDS. Not interested / Do not call only count when a
// person answered one of their calls (or they called in and got through).
export const leadAnswered = (lead: string, ids: string) => `(${lead}.status = ANY(${ids}::text[]) AND (
  ${lead}.status NOT IN ('not_interested', 'do_not_call')
  OR coalesce(${lead}.last_called_at < '${RECORDED_FROM}'::timestamptz, true)
  OR EXISTS (SELECT 1 FROM crm_events e WHERE e.lead_id = ${lead}.id AND (
    (e.type = 'inbound' AND e.data->>'result' = 'answered') OR (e.type = 'call' AND ${PERSON_ANSWERED})))))`;
