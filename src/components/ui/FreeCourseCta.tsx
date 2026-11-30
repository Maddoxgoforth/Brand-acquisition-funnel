"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { CALL_QUESTION, SMS_CONSENT, isMinor, qualifiesForAds, type FunnelId } from "@/lib/crm/constants";
import {
  affiliateRef,
  attribution,
  identifyForAds,
  newEventId,
  pixelEvent,
  trackStep,
  visitorId,
} from "@/lib/tracking";

// Countries people can opt in from. UK, AU and NZ numbers are often typed
// with a leading 0 ("07700 900123"), which is dropped once the code is in front.
const COUNTRIES = [
  { id: "US", flag: "🇺🇸", code: "1", placeholder: "(201) 555-0123" },
  { id: "CA", flag: "🇨🇦", code: "1", placeholder: "(416) 555-0123" },
  { id: "UK", flag: "🇬🇧", code: "44", placeholder: "07700 900123" },
  { id: "AU", flag: "🇦🇺", code: "61", placeholder: "0412 345 678" },
  { id: "NZ", flag: "🇳🇿", code: "64", placeholder: "021 123 4567" },
] as const;

// Full international number, e.g. "+44 7700900123", so the CRM can dial it.
function withCountryCode(countryId: string, raw: string) {
  const country = COUNTRIES.find((c) => c.id === countryId) ?? COUNTRIES[0];
  const typed = raw.trim();
  let digits = typed.replace(/\D/g, "");
  // They typed the country code themselves: "+61 412…", "0061 412…" or "1 201…".
  if (typed.startsWith("+") || typed.startsWith("00")) {
    digits = digits.replace(/^0+/, "");
    if (digits.startsWith(country.code)) digits = digits.slice(country.code.length);
  } else if (country.code === "1" && digits.length === 11 && digits.startsWith("1")) {
    digits = digits.slice(1);
  }
  digits = digits.replace(/^0+/, "");
  return `+${country.code} ${digits}`;
}

// `funnel` decides which CRM tab the lead lands in: "organic" (the main free
// course page) or "ads" (the /free-training quiz funnel). `answers` (the quiz)
// are saved on the lead. `locked` greys the button out until the VSL unlocks it.
export default function FreeCourseCta({
  label = "Get Free Access",
  funnel = "organic",
  answers,
  getAnswers,
  locked = false,
  lockedLabel,
}: {
  label?: string;
  funnel?: FunnelId;
  answers?: Record<string, string>;
  getAnswers?: () => Record<string, string>;
  locked?: boolean;
  lockedLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<
    "idle" | "submitting" | "success" | "error" | "limited"
  >("idle");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState<string>("US");
  // Ads funnel only: "We'll give you a quick call... Is that okay?" Either answer
  // opts them in as normal; the answer is saved on the lead.
  const askCall = funnel === "ads";
  const [callOk, setCallOk] = useState<"" | "Yes" | "No">("");
  const [callMissing, setCallMissing] = useState(false);
  // Must start unticked and stay optional (carrier rules for texting).
  const [smsOk, setSmsOk] = useState(false);
  const countryInfo = COUNTRIES.find((c) => c.id === country) ?? COUNTRIES[0];

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (askCall && !callOk) {
      setCallMissing(true);
      return;
    }
    setStatus("submitting");
    const eventId = newEventId();
    const fullPhone = withCountryCode(country, phone);

    const sentAnswers: Record<string, string> = {
      ...(getAnswers ? getAnswers() : answers),
      ...(askCall ? { [CALL_QUESTION]: callOk } : {}),
      ...(smsOk ? { [SMS_CONSENT]: "Yes" } : {}),
    };
    // Ad opt-ins are reported only when 18+ with a job (see qualifiesForAds).
    const reportLead = funnel !== "ads" || qualifiesForAds(sentAnswers);
    const shareContact = !(funnel === "ads" && isMinor(sentAnswers));

    try {
      const res = await fetch("/api/free-course-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          phone: fullPhone,
          funnel,
          answers: sentAnswers,
          attribution: attribution(),
          affiliate: affiliateRef(),
          eventId,
          visitor: visitorId(),
        }),
      });

      if (res.status === 429) {
        setStatus("limited");
        return;
      }
      if (!res.ok) throw new Error("Request failed");
      // Same event id as the server's Conversions API event: Meta keeps one.
      if (reportLead) {
        if (shareContact) await identifyForAds("", fullPhone);
        pixelEvent("Lead", { content_name: funnel === "ads" ? "free_course_ad_funnel" : "free_course" }, eventId);
      }
      setStatus("success");
      router.push("/free-course/confirmation");
    } catch {
      setStatus("error");
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={locked}
        onClick={() => {
          setOpen(true);
          trackStep(funnel, "form_open");
        }}
        className="w-full rounded-full bg-accent px-10 py-7 text-center text-2xl font-extrabold text-white shadow-lg shadow-accent/30 transition-colors hover:bg-accent-dim disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none"
      >
        {locked ? lockedLabel ?? `🔒 ${label}` : label}
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 px-6 py-10">
          <div className="w-full max-w-sm rounded-2xl border border-border bg-background p-6 shadow-lg">
            <div className="relative text-center">
              <p className="text-xs font-bold uppercase tracking-widest text-accent">
                Free Access
              </p>
              <p className="mt-1 text-xl font-extrabold">
                Claim Your Free Course
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="absolute -top-1 right-0 text-muted hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {status === "success" ? (
              <p className="mt-6 text-center text-muted">
                You&apos;re in! We&apos;ll give you a call in the next 5
                minutes to get you set up.
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3">
                <p className="text-sm text-muted">
                  Drop your details below and we&apos;ll get you set up.
                </p>

                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="First name"
                  className="rounded-xl border border-border bg-background-elevated px-4 py-3 text-foreground placeholder:text-muted"
                />
                <div className="flex gap-2">
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    aria-label="Country code"
                    className="rounded-xl border border-border bg-background-elevated px-2 text-foreground"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.flag} +{c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={countryInfo.placeholder}
                    className="w-full rounded-xl border border-border bg-background-elevated px-4 py-3 text-foreground placeholder:text-muted"
                  />
                </div>

                {askCall ? (
                  <div className="mt-1">
                    <p className="text-sm font-bold">
                      We&apos;ll give you a quick call to get you set up with
                      everything. Is that okay?
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      My team will call to give you access to everything. It
                      only takes a few minutes.
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {(["Yes", "No"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            setCallOk(v);
                            setCallMissing(false);
                          }}
                          className={`rounded-xl border-2 px-3 py-3 font-bold transition-colors ${
                            callOk === v
                              ? "border-accent bg-accent text-white"
                              : "border-border bg-background-elevated text-foreground"
                          }`}
                        >
                          {v === "Yes" ? "✅ Yes, call me" : "Not right now"}
                        </button>
                      ))}
                    </div>
                    {callMissing ? (
                      <p className="mt-1 text-sm text-danger">Pick yes or no.</p>
                    ) : null}
                  </div>
                ) : null}

                <label className="mt-1 flex items-start gap-2 text-left text-[11px] leading-snug text-muted">
                  <input
                    type="checkbox"
                    checked={smsOk}
                    onChange={(e) => setSmsOk(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <span>
                    Optional: I&apos;m 18 or older and agree to receive
                    recurring marketing and follow-up texts from Mad Media LLC
                    (Brand Acquisition) at this number about my free course
                    and coaching programs. Consent is not a condition of the
                    free course or any purchase. Message frequency varies, up
                    to 8 per month. Message and data rates may apply. Reply
                    STOP to opt out, HELP for help. See our{" "}
                    <a href="/privacy" target="_blank" className="underline">
                      Privacy Policy
                    </a>{" "}
                    and{" "}
                    <a href="/terms" target="_blank" className="underline">
                      Terms
                    </a>
                    .
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={status === "submitting"}
                  className="mt-2 rounded-full bg-accent px-6 py-4 font-extrabold text-white shadow-lg shadow-accent/30 transition-colors hover:bg-accent-dim disabled:opacity-60"
                >
                  {status === "submitting"
                    ? "Submitting..."
                    : "Claim My Free Course"}
                </button>

                {status === "error" ? (
                  <p className="text-sm text-danger">
                    Something went wrong. Try again.
                  </p>
                ) : null}
                {status === "limited" ? (
                  <p className="text-sm text-danger">
                    Too many sign-ups from this connection. Please try again in an hour.
                  </p>
                ) : null}

              </form>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
