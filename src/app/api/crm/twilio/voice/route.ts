import { canAccess, isOptInSource } from "@/lib/crm/constants";
import { getLead, liveRoom, recordCall, setLiveCallRoom } from "@/lib/crm/leads";
import { listenInEnabled } from "@/lib/crm/settings";
import {
  callerFromIdentity,
  escapeXml,
  missingTwilioEnv,
  readTwilioRequest,
  twilioPost,
} from "@/lib/crm/twilio";
import { getActiveMember } from "@/lib/crm/users";

// Twilio calls this URL (set as the TwiML App's Voice Request URL) the moment
// the browser dialer starts a call, asking "what should I do with it?". We
// answer: dial this lead's number, showing our Twilio number as caller ID.
//
// The browser only sends a lead id. The number to dial always comes from the
// CRM database, so this endpoint can't be used to call arbitrary numbers.

function twiml(body: string, status = 200) {
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`,
    { status, headers: { "Content-Type": "text/xml" } }
  );
}

function callStatusUrl(request: Request) {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") ?? "https";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  return `${proto}://${host}/api/crm/twilio/call-status`;
}

const say = (message: string) => twiml(`<Say>${escapeXml(message)}</Say>`);

// Listen-in (owner, Dec 16 2026). Someone clicked 🎧 Listen / Whisper / Join
// on the Dashboard: their browser call joins the call's conference room.
//   listen  = muted, nobody hears them (anyone signed in)
//   whisper = only the closer hears them (owner only)
//   join    = everyone hears them (owner only)
// Listeners never end the call when they leave.
async function joinAsListener(params: Record<string, string>) {
  const caller = callerFromIdentity(params.From ?? params.Caller);
  if (!caller?.actorId) return say("You need to be signed in to the CRM to listen in.");
  const room = params.ListenRoom ?? "";
  const live = /^call-CA[0-9a-f]{32}$/i.test(room) ? await liveRoom(room) : null;
  if (!live) return say("That call has already ended.");
  const mode = params.Mode === "whisper" || params.Mode === "join" ? params.Mode : "listen";
  if (mode !== "listen" && caller.actorId !== "owner") return say("Only the owner can whisper or join calls.");
  const attrs =
    mode === "listen" ? `muted="true"` : mode === "whisper" ? `coach="${escapeXml(live.sid)}"` : "";
  return twiml(
    `<Dial><Conference ${attrs} beep="false" startConferenceOnEnter="false" endConferenceOnExit="false">${escapeXml(room)}</Conference></Dial>`
  );
}

export async function POST(request: Request) {
  if (missingTwilioEnv().length > 0) {
    return new Response("Twilio is not configured", { status: 503 });
  }
  const params = await readTwilioRequest(request);
  if (!params) return new Response("Invalid signature", { status: 403 });

  try {
    if (params.ListenRoom) return await joinAsListener(params);
    const lead = params.LeadId ? await getLead(params.LeadId) : null;
    if (!lead) return say("That lead could not be found.");

    // Only dial leads from lists this caller is allowed to see. The request
    // is already proven to come from Twilio for a signed-in dialer, so if
    // the identity is missing we log it rather than block every call.
    const caller = callerFromIdentity(params.From ?? params.Caller);
    if (!caller) {
      console.error("CRM voice webhook: no dialer identity on the call.");
    } else if (!canAccess(caller.access, lead.source)) {
      return say("That lead could not be found.");
    }
    if (lead.blockedAt) {
      return say("This number is blocked.");
    }
    if (lead.status === "do_not_call") {
      return say("This lead is marked do not call.");
    }
    if (!lead.phoneE164) {
      return say("This lead does not have a valid phone number.");
    }

    // Credit the call to whoever placed it.
    let actor = null;
    if (caller?.actorId === "owner") actor = { id: "owner", name: "Owner" };
    else if (caller?.actorId) {
      const member = await getActiveMember(caller.actorId);
      if (member) actor = { id: member.id, name: member.name };
    }
    await recordCall(
      lead.id,
      params.CallSid ?? "",
      actor,
      !isOptInSource(lead.source) && Boolean(caller?.access.applications)
    );

    // Twilio reports when the lead picks up and when the call ends, so the
    // CRM can show who's on the phone with them (see call-status).
    const statusUrl = escapeXml(callStatusUrl(request));
    // Every answered call is recorded (both sides, owner Nov 23 2026); the
    // recording is attached to this call in the lead's history (../recording).
    const recordingUrl = escapeXml(callStatusUrl(request).replace(/call-status$/, "recording"));

    // Listen-in on: the call runs in a conference room ("call-<dialer CallSid>").
    // Twilio dials the lead into the room (ringing heard through it, both
    // sides recorded on the lead's leg), the closer's browser joins it, and
    // either side hanging up ends it. Status and recording callbacks carry
    // ?dialer=<CallSid> so they land on this call like before. If Twilio
    // refuses, the call falls back to the direct dial below.
    const dialerSid = params.CallSid ?? "";
    if (dialerSid && (await listenInEnabled())) {
      const room = `call-${dialerSid}`;
      const tag = `dialer=${encodeURIComponent(dialerSid)}`;
      try {
        await twilioPost(`Conferences/${encodeURIComponent(room)}/Participants.json`, {
          From: process.env.TWILIO_PHONE_NUMBER!,
          To: lead.phoneE164,
          EarlyMedia: "true",
          Beep: "false",
          StartConferenceOnEnter: "true",
          EndConferenceOnExit: "true",
          Timeout: "30",
          StatusCallback: `${callStatusUrl(request)}?${tag}`,
          StatusCallbackMethod: "POST",
          StatusCallbackEvent: ["ringing", "answered", "completed"],
          Record: "true",
          RecordingChannels: "dual",
          RecordingStatusCallback: `${callStatusUrl(request).replace(/call-status$/, "recording")}?${tag}`,
          RecordingStatusCallbackMethod: "POST",
          RecordingStatusCallbackEvent: "completed",
        });
        await setLiveCallRoom(dialerSid, room);
        return twiml(
          `<Dial><Conference beep="false" startConferenceOnEnter="true" endConferenceOnExit="true" waitUrl="">${escapeXml(room)}</Conference></Dial>`
        );
      } catch (error) {
        console.error("Listen-in room failed, dialing directly:", error);
      }
    }

    return twiml(
      `<Dial callerId="${escapeXml(process.env.TWILIO_PHONE_NUMBER!)}" answerOnBridge="true" ` +
        `record="record-from-answer-dual" recordingStatusCallback="${recordingUrl}" ` +
        `recordingStatusCallbackEvent="completed" recordingStatusCallbackMethod="POST">` +
        `<Number statusCallbackEvent="ringing answered completed" statusCallback="${statusUrl}" statusCallbackMethod="POST">` +
        `${escapeXml(lead.phoneE164)}</Number></Dial>`
    );
  } catch (error) {
    console.error("CRM voice webhook failed:", error);
    return say("Something went wrong placing this call.");
  }
}
