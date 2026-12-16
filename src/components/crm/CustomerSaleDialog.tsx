"use client";

import { useState, type FormEvent } from "react";

import type { Lead } from "@/lib/crm/constants";

export type CustomerSaleInput = { price: string; cash: string; split: string };

const field = "mt-1 w-full rounded-lg border border-border px-3 py-2 outline-none focus:border-accent";

// Asked when a customer moves into Mid- or High-ticket closed (owner, Dec 16
// 2026): the total price it closed for and the cash collected (both
// required; cash collected is what gets tracked), plus how the payments were
// split (optional). Cancelling leaves the customer where they were.
export default function CustomerSaleDialog({
  lead,
  label,
  onCancel,
  onConfirm,
}: {
  lead: Lead;
  label: string;
  onCancel: () => void;
  // Resolves to null when saved, or to an error message to show.
  onConfirm: (sale: CustomerSaleInput) => Promise<string | null>;
}) {
  const money = (n: number | null) => (n == null ? "" : String(n));
  const [price, setPrice] = useState(money(lead.customerClosePrice));
  const [cash, setCash] = useState(money(lead.customerCashCollected));
  const [split, setSplit] = useState(lead.customerPaymentSplit ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const num = (v: string) => Number(v.replace(/[$,\s]/g, ""));
    if (!price.trim() || !(num(price) > 0)) return setError("Enter the total price they closed for.");
    if (!cash.trim() || !(num(cash) >= 0)) return setError("Enter the cash collected.");
    if (num(cash) > num(price)) return setError("Cash collected can't be more than the total price.");
    setBusy(true);
    setError(null);
    const problem = await onConfirm({ price, cash, split });
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6" onClick={onCancel}>
      <form
        noValidate
        onSubmit={submit}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-border bg-background p-6 shadow-lg"
      >
        <p className="text-xs font-bold uppercase tracking-widest text-accent">{label}</p>
        <h2 className="mt-1 text-xl font-extrabold">What did {lead.name || "this customer"} close for?</h2>

        <label className="mt-5 block text-sm font-semibold">
          Total price
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 text-muted">$</span>
            <input inputMode="decimal" autoFocus value={price} onChange={(e) => setPrice(e.target.value)} placeholder="3000" className={`${field} pl-7`} />
          </div>
        </label>
        <label className="mt-3 block text-sm font-semibold">
          Cash collected
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 text-muted">$</span>
            <input inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="1500" className={`${field} pl-7`} />
          </div>
          <span className="mt-1 block text-xs font-normal text-muted">What they actually paid so far.</span>
        </label>
        <label className="mt-3 block text-sm font-semibold">
          How the payments are split <span className="font-normal text-muted">(optional)</span>
          <textarea
            value={split}
            onChange={(e) => setSplit(e.target.value)}
            placeholder="e.g. $1,500 today, $750 on Jan 15, $750 on Feb 15"
            className={`${field} h-20 text-sm`}
          />
        </label>

        {error ? <p className="mt-4 text-sm font-semibold text-danger">{error}</p> : null}

        <div className="mt-6 flex gap-3">
          <button type="submit" disabled={busy} className="rounded-full bg-accent px-6 py-2.5 font-bold text-white hover:bg-accent-dim disabled:opacity-40">
            {busy ? "Saving…" : "Save close"}
          </button>
          <button type="button" onClick={onCancel} className="px-3 font-bold text-muted hover:text-foreground">
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
