import { endLiveCall, markCallMoment, markLiveCallAnswered } from "@/lib/crm/leads";
import { missingTwilioEnv, twilioCallStatus, readTwilioRequest, twilioPost } from "@/lib/crm/twilio";

// Twilio's status callback for the lead's leg of a call placed from the CRM
// dialer (set on <Number> in ../voice). ParentCallSid is the browser's call,
// which recordCall saved as the lead's live_call_sid:
//   answered  → the lead picked up: show "On a call with NAME"
//   ringing   → when it started ringing (for the dial KPI)
//   completed → the call ended (or was never answered): clear it
export async function POST(request: Request) {
  if (missingTwilioEnv().length > 0) return new Response("Twilio is not configured", { status: 503 });
  const params = await readTwilioRequest(request);
  if (!params) return new Response("Invalid signature", { status: 403 });

  // Listen-in calls (conference room) put the dialer's CallSid in the URL.
  const dialer = new URL(request.url).searchParams.get("dialer");
  const sid = dialer || params.ParentCallSid || params.CallSid || "";
  try {
    if (sid) {
      const sent = new Date(params.Timestamp ?? "");
      const at = (Number.isNaN(sent.getTime()) ? new Date() : sent).toISOString();
      if (params.CallStatus === "ringing") await markCallMoment(sid, "ringAt", at);
      else if (params.CallStatus === "in-progress") {
        // Room call: if the closer hung up while it rang, don't leave the
        // lead alone in an empty room.
        const closer = dialer ? await twilioCallStatus(dialer).catch(() => null) : "in-progress";
        if (dialer && closer && closer !== "in-progress" && params.CallSid) {
          await twilioPost(`Calls/${encodeURIComponent(params.CallSid)}.json`, { Status: "completed" }).catch(() => {});
        } else {
          await markCallMoment(sid, "answeredAt", at);
          await markLiveCallAnswered(sid);
        }
      }
      else if (["completed", "busy", "no-answer", "canceled", "failed"].includes(params.CallStatus ?? "")) {
        await markCallMoment(sid, "endAt", at);
        await endLiveCall(sid);
        // In a room, the closer would otherwise sit alone after a no-answer.
        if (dialer) {
          await twilioPost(`Calls/${encodeURIComponent(dialer)}.json`, { Status: "completed" }).catch(() => {});
        }
      }
    }
  } catch (error) {
    console.error("CRM call-status webhook failed:", error);
  }
  return new Response(null, { status: 204 });
}
