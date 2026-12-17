import { after } from "next/server";

import { AUTO_REVIEW_MIN_SECONDS, callEventIdBySid, reviewCall } from "@/lib/crm/callReview";
import { attachCallRecording } from "@/lib/crm/leads";
import { missingTwilioEnv, readTwilioRequest } from "@/lib/crm/twilio";

// Transcribing + grading a long call can take a minute or two.
export const maxDuration = 300;

// Twilio's recording status callback for calls placed from the CRM dialer
// (record="record-from-answer-dual" on the <Dial> in ../voice). CallSid is the
// dialer's call, which recordCall saved on the lead's "call" event.
// Recordings of a minute or more get an AI review afterwards (callReview.ts,
// owner Dec 16 2026); Twilio gets its answer right away.
export async function POST(request: Request) {
  if (missingTwilioEnv().length > 0) return new Response("Twilio is not configured", { status: 503 });
  const params = await readTwilioRequest(request);
  if (!params) return new Response("Invalid signature", { status: 403 });

  const seconds = Number(params.RecordingDuration ?? 0);
  // Listen-in calls record the lead's leg; ?dialer= is the dialer's call.
  const callSidParam = new URL(request.url).searchParams.get("dialer") || params.CallSid;
  try {
    if (params.RecordingStatus === "completed" && callSidParam && params.RecordingSid && seconds >= 1) {
      await attachCallRecording(callSidParam, params.RecordingSid, seconds);
      if (seconds >= AUTO_REVIEW_MIN_SECONDS && process.env.OPENAI_API_KEY) {
        const callSid = callSidParam;
        after(async () => {
          const id = await callEventIdBySid(callSid);
          if (id) await reviewCall(id).catch((e) => console.error("AI call review failed:", e));
        });
      }
    }
  } catch (error) {
    console.error("CRM recording webhook failed:", error);
  }
  return new Response(null, { status: 204 });
}
