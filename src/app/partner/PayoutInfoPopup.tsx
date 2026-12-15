"use client";

import { useActionState, useState } from "react";

import { savePayoutAddressAction, savePayoutZelleAction, type PopupState } from "./actions";

// Owner's request (Dec 15 2026): partners who saved bank details but no
// mailing address see this on every page until they answer. Step 1 asks for
// the address + wire routing number (needed to send a wire). Step 2 offers
// Zelle: Continue asks for their Zelle name and phone, No skips it.

const ERRORS: Record<string, string> = {
  missing_street: "Enter your street address.",
  missing_city: "Enter your city.",
  bad_state: "Enter your state as 2 letters, like VA.",
  bad_zip: "Enter a 5-digit ZIP code.",
  bad_wire_routing: "That wire routing number doesn't look right. Check it in your bank's app, or leave it blank.",
  missing_name: "Enter the name on your Zelle account.",
  bad_phone: "Enter the 10-digit phone number your Zelle uses.",
};

const input =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";
const label = "block text-sm font-medium text-slate-950";
const primary = "rounded-lg bg-slate-950 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60";
const secondary = "rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60";
const empty: PopupState = { error: "" };

function Bang({ tone }: { tone: "amber" | "indigo" }) {
  const c = tone === "amber" ? "bg-amber-100 text-amber-700" : "bg-indigo-100 text-indigo-700";
  return <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg font-bold ${c}`} aria-hidden="true">!</span>;
}

function AddressStep() {
  const [state, action, pending] = useActionState(savePayoutAddressAction, empty);
  const v = state.values ?? {};
  return (
    <>
      <div className="flex items-start gap-3">
        <Bang tone="amber" />
        <div>
          <h2 id="payout-info-title" className="text-lg font-semibold text-slate-950">We need more information from you for your payout</h2>
          <p className="mt-1 text-sm text-slate-600">To send your payout by wire we need your mailing address. It only takes a minute.</p>
        </div>
      </div>
      <form key={JSON.stringify(v)} action={action} className="mt-5 grid gap-4 sm:grid-cols-6" autoComplete="on">
        <div className="sm:col-span-6">
          <label className={label} htmlFor="street">Street address</label>
          <input id="street" name="street" defaultValue={v.street} required autoComplete="address-line1" className={input} />
        </div>
        <div className="sm:col-span-6">
          <label className={label} htmlFor="street2">Apt, suite, unit <span className="font-normal text-slate-500">(optional)</span></label>
          <input id="street2" name="street2" defaultValue={v.street2} autoComplete="address-line2" className={input} />
        </div>
        <div className="sm:col-span-3">
          <label className={label} htmlFor="city">City</label>
          <input id="city" name="city" defaultValue={v.city} required autoComplete="address-level2" className={input} />
        </div>
        <div className="sm:col-span-1">
          <label className={label} htmlFor="state">State</label>
          <input id="state" name="state" defaultValue={v.state} required maxLength={2} placeholder="VA" autoComplete="address-level1" className={`${input} uppercase`} />
        </div>
        <div className="sm:col-span-2">
          <label className={label} htmlFor="zip">ZIP code</label>
          <input id="zip" name="zip" defaultValue={v.zip} required inputMode="numeric" maxLength={10} autoComplete="postal-code" className={input} />
        </div>
        <div className="sm:col-span-6">
          <label className={label} htmlFor="wireRouting">Wire routing number <span className="font-normal text-slate-500">(if your bank has a different one for wires)</span></label>
          <input id="wireRouting" name="wireRouting" defaultValue={v.wireRouting} inputMode="numeric" maxLength={9} placeholder="9 digits" autoComplete="off" className={input} />
          <p className="mt-1 text-[13px] text-slate-500">Find it in your bank&apos;s app under wire transfer details. Leave it blank if it&apos;s the same routing number you already gave us.</p>
        </div>
        {state.error ? <p className="text-sm font-medium text-red-600 sm:col-span-6">{ERRORS[state.error] ?? "Something went wrong. Please try again."}</p> : null}
        <div className="sm:col-span-6">
          <button type="submit" className={primary} disabled={pending}>{pending ? "Saving..." : "Save and continue"}</button>
        </div>
      </form>
    </>
  );
}

function ZelleStep({ name }: { name: string }) {
  const [state, action, pending] = useActionState(savePayoutZelleAction, empty);
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <>
        <div className="flex items-start gap-3">
          <Bang tone="indigo" />
          <div>
            <h2 id="payout-info-title" className="text-lg font-semibold text-slate-950">Get payments with Zelle</h2>
            <p className="mt-1 text-sm text-slate-600">Thanks, your address is saved. Want your payouts sent with Zelle too?</p>
          </div>
        </div>
        <form action={action} className="mt-5 flex flex-wrap gap-3">
          <input type="hidden" name="choice" value="no" />
          <button type="button" className={primary} onClick={() => setAsking(true)} disabled={pending}>Continue</button>
          <button type="submit" className={secondary} disabled={pending}>{pending ? "Saving..." : "No"}</button>
        </form>
        {state.error ? <p className="mt-3 text-sm font-medium text-red-600">Something went wrong. Please try again.</p> : null}
      </>
    );
  }
  return (
    <>
      <div className="flex items-start gap-3">
        <Bang tone="indigo" />
        <div>
          <h2 id="payout-info-title" className="text-lg font-semibold text-slate-950">Get payments with Zelle</h2>
          <p className="mt-1 text-sm text-slate-600">Enter the name and phone number on your Zelle account.</p>
        </div>
      </div>
      <form key={JSON.stringify(state.values ?? {})} action={action} className="mt-5 grid gap-4">
        <input type="hidden" name="choice" value="yes" />
        <div>
          <label className={label} htmlFor="zelleName">Name</label>
          <input id="zelleName" name="zelleName" required defaultValue={state.values?.zelleName ?? name} autoComplete="name" className={input} />
        </div>
        <div>
          <label className={label} htmlFor="zellePhone">Phone number</label>
          <input id="zellePhone" name="zellePhone" defaultValue={state.values?.zellePhone} required type="tel" inputMode="tel" placeholder="(555) 555-5555" autoComplete="tel" className={input} />
        </div>
        {state.error ? <p className="text-sm font-medium text-red-600">{ERRORS[state.error] ?? "Something went wrong. Please try again."}</p> : null}
        <div className="flex flex-wrap gap-3">
          <button type="submit" className={primary} disabled={pending}>{pending ? "Saving..." : "Save"}</button>
          <button type="button" className={secondary} onClick={() => setAsking(false)} disabled={pending}>Back</button>
        </div>
      </form>
    </>
  );
}

export default function PayoutInfoPopup({ step, name }: { step: "address" | "zelle"; name: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/50 px-4 py-10 sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="payout-info-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        {step === "address" ? <AddressStep /> : <ZelleStep name={name} />}
      </div>
    </div>
  );
}
