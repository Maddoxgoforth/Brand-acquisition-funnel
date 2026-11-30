import { NextResponse } from "next/server";

import { CALL_QUESTION, SMS_CONSENT, SMS_CONSENT_VERSION, isMinor, qualifiesForAds } from "@/lib/crm/constants";
import { attributeLeads } from "@/lib/crm/affiliates";
import { addLeads, allowOptInFromIp, recordSiteEvent } from "@/lib/crm/leads";
import { requestContext, sendMetaEvent } from "@/lib/meta";
import { sendTikTokEvent } from "@/lib/tiktok";

type LeadBody = {
  name: string;
  email: string;
  phone: string;
};

// Which page the opt-in came from: "organic" = the main free course page,
// "ads" = the /free-training quiz funnel for cold traffic.
type Funnel = "organic" | "ads";

const ATTRIBUTION_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "fbclid",
  "fbc",
  "fbp",
  "ttclid",
  "ttp",
  "landing_page",
  "landing_url",
];

function pickStrings(input: unknown, keys?: string[], max = 500) {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input)) {
    if (keys && !keys.includes(key)) continue;
    if (typeof value === "string" && value.trim()) out[key.slice(0, 80)] = value.trim().slice(0, max);
  }
  return out;
}

async function sendToDiscord(lead: LeadBody, funnel: Funnel, callNow?: string) {
  const webhookUrl = process.env.DISCORD_FREE_COURSE_WEBHOOK_URL;
  if (!webhookUrl) return;

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        embeds: [
          {
            title: funnel === "ads" ? "New Free Course Ad Opt-in 🎯" : "New Free Course Organic Opt-in 🌱",
            color: 0x2563eb,
            fields: [
              { name: "Name", value: lead.name, inline: true },
              ...(lead.email ? [{ name: "Email", value: lead.email, inline: true }] : []),
              { name: "Phone", value: lead.phone, inline: true },
              ...(callNow ? [{ name: "Call now?", value: callNow === "Yes" ? "✅ YES" : "Not right now", inline: true }] : []),
            ],
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error(`Discord webhook failed: ${res.status}`);
    }
  } catch (error) {
    console.error("Discord webhook request failed:", error);
  }
}

// Slack's message formatting treats <...> as links and @-mentions, so a
// visitor typing "<!channel>" as their name could ping everyone. Escape it.
function slackText(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Same best-effort pattern as Discord: skipped when the env var is unset,
// and a Slack failure never blocks the visitor.
async function sendToSlack(lead: LeadBody, crmUrl: string, funnel: Funnel) {
  const webhookUrl = process.env.SLACK_FREE_COURSE_WEBHOOK_URL;
  if (!webhookUrl) return;

  const summary = `New free course ${funnel === "ads" ? "ad opt-in" : "application"}: ${slackText(lead.name)}`;
  // <!channel> is Slack's @channel: it notifies everyone in the channel,
  // including a push to their phones, so leads get called fast. `text` is
  // what the phone notification shows.
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `<!channel> ${summary}`,
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: `<!channel> :tada: *${summary}*` },
          },
          {
            type: "section",
            fields: [
              { type: "mrkdwn", text: `*Name*\n${slackText(lead.name)}` },
              { type: "mrkdwn", text: `*Phone*\n${slackText(lead.phone)}` },
              ...(lead.email ? [{ type: "mrkdwn", text: `*Email*\n${slackText(lead.email)}` }] : []),
            ],
          },
          {
            type: "context",
            elements: [
              { type: "mrkdwn", text: `<${crmUrl}|Open the CRM> to call them.` },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      console.error(`Slack webhook failed: ${res.status}`);
    }
  } catch (error) {
    console.error("Slack webhook request failed:", error);
  }
}

// Files the lead in the private CRM (/crm): "Organic opt-ins" or "Ad
// opt-ins", with the quiz answers as extra info and the ad source. Best-effort
// like the Discord step: if the CRM database is missing or down, the visitor
// still gets their confirmation page.
async function saveToCrm(
  lead: LeadBody,
  funnel: Funnel,
  answers: Record<string, string>,
  attribution: Record<string, string>,
  affiliate = ""
) {
  try {
    const result = await addLeads(
      funnel === "ads" ? "ad_free_course_application" : "free_course_application",
      [{ name: lead.name, email: lead.email, phone: lead.phone, extra: answers, attribution }],
      funnel === "ads" ? "ad funnel form" : "free-course form"
    );
    // Came through an affiliate's link: credit the new lead to them. Only the
    // organic page counts, and leads already in the CRM are never re-assigned.
    if (affiliate && funnel !== "ads") {
      await attributeLeads(affiliate, result.leads.map((l) => l.id));
    }
  } catch (error) {
    console.error("Saving free-course lead to CRM failed:", error);
  }
}

export async function POST(request: Request) {
  let body: LeadBody & {
    funnel?: unknown;
    answers?: unknown;
    attribution?: unknown;
    eventId?: unknown;
    visitor?: unknown;
    affiliate?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  // Email was removed from the opt-in form (owner, Nov 15 2026): optional now.
  const { name, phone } = body;
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!name || !phone) {
    return NextResponse.json(
      { error: "Missing required fields" },
      { status: 400 }
    );
  }

  const funnel: Funnel = body.funnel === "ads" ? "ads" : "organic";
  const answers = pickStrings(body.answers, undefined, 300);
  // Proof of text consent: stamped here, never by the browser. Minors never count.
  if (answers[SMS_CONSENT] === "Yes" && !isMinor(answers)) {
    answers[SMS_CONSENT] = `Yes, ${new Date().toISOString()} (form ${SMS_CONSENT_VERSION})`;
  } else {
    delete answers[SMS_CONSENT];
  }
  const affiliate = typeof body.affiliate === "string" ? body.affiliate.trim().toLowerCase().slice(0, 40) : "";
  const { ip, userAgent } = requestContext(request);
  // Max 3 opt-ins per IP per hour (owner, Nov 24 2026). A blocked attempt is
  // not saved, not posted to Slack/Discord and not reported to Meta/TikTok.
  // If the check itself fails, the opt-in goes through.
  const allowed = await allowOptInFromIp(ip).catch((e) => {
    console.error("Opt-in IP limit check failed:", e);
    return true;
  });
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many sign-ups from this connection. Please try again in an hour." },
      { status: 429 }
    );
  }
  const attribution: Record<string, string> = {
    ...pickStrings(body.attribution, ATTRIBUTION_KEYS),
    ...(ip ? { ip } : {}),
    ...(userAgent ? { user_agent: userAgent.slice(0, 400) } : {}),
  };
  const eventId =
    typeof body.eventId === "string" && body.eventId ? body.eventId.slice(0, 100) : crypto.randomUUID();

  const crmUrl = new URL("/crm", request.url).toString();
  // Ad opt-ins are reported as a Lead only when 18+ with a job (see
  // qualifiesForAds); everyone is still saved and called.
  const reportLead = funnel !== "ads" || qualifiesForAds(answers);
  const shareContact = !(funnel === "ads" && isMinor(answers));
  await Promise.all([
    sendToDiscord({ name, email, phone }, funnel, answers[CALL_QUESTION]),
    sendToSlack({ name, email, phone }, crmUrl, funnel),
    saveToCrm({ name, email, phone }, funnel, answers, attribution, affiliate),
    // Same event id as the browser Pixel's Lead event, so Meta counts it once.
    !reportLead ? Promise.resolve() : sendMetaEvent({
      name: "Lead",
      eventId,
      url: attribution.landing_url || request.headers.get("referer") || undefined,
      user: {
        ...(shareContact ? { email, phone, firstName: name } : {}),
        ip,
        userAgent,
        fbc: attribution.fbc,
        fbp: attribution.fbp,
      },
      customData: { lead_source: funnel === "ads" ? "ad_funnel" : "organic" },
    }),
    // TikTok's version of the same opt-in, same event id as the browser pixel.
    !reportLead ? Promise.resolve() : sendTikTokEvent({
      name: "Lead", // TikTok's "Submit form" event
      eventId,
      url: attribution.landing_url || request.headers.get("referer") || undefined,
      user: {
        ...(shareContact ? { email, phone } : {}),
        ip,
        userAgent,
        ttp: attribution.ttp,
        ttclid: attribution.ttclid,
      },
      properties: { content_name: funnel === "ads" ? "free_course_ad_funnel" : "free_course" },
    }),
    typeof body.visitor === "string" && body.visitor
      ? recordSiteEvent(body.visitor, funnel, "optin", attribution.utm_campaign ?? "").catch(() => {})
      : Promise.resolve(),
  ]);

  return NextResponse.json({ ok: true });
}
