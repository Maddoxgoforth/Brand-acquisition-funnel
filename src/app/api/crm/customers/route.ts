import { crmRoute, noAccess, readJson } from "@/lib/crm/api";
import { sessionActor } from "@/lib/crm/auth";
import { isCustomerStatus, zonedTimeToIso } from "@/lib/crm/constants";
import { aiCheckinNotes, aiCheckinOverview } from "@/lib/crm/callReview";
import { getLead } from "@/lib/crm/leads";
import { NotACustomerError, type CustomerSale, listCustomers, setCustomerNotes, setCustomerStatus } from "@/lib/crm/customers";

// "Fill with AI" may transcribe a call first.
export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Customers board (owner, Nov 24 2026). Only people with Customers access
// (Team tab checkbox, owner Dec 16 2026) see it.
export async function GET(request: Request) {
  return crmRoute(request, async (session) => {
    if (!session.access.customers) return noAccess();
    return Response.json({ leads: await listCustomers() }, { headers: { "Cache-Control": "no-store" } });
  });
}

// { id, status, call? }: move a customer to another column. Mid- and
// High-ticket call booked need call: { date: "2026-12-20", time: "15:00",
// timeZone: "America/New_York" } (owner, Dec 16 2026). Mid- and
// High-ticket closed need sale: { price, cash, split? } — total price, cash
// collected (dollars), and optional text on how payments were split.
// { id, notes: { field: text } }: save check-in notes.
export async function POST(request: Request) {
  return crmRoute(request, async (session) => {
    if (!session.access.customers) return noAccess();
    const b = (await readJson(request)) as Record<string, unknown> | null;
    // { id, ai: "overview" | "all" | <check-in field id> }: the 🤖 AI notes
    // overview, or fill empty / one check-in note(s) from their recorded calls
    // with AI (owner, Dec 16 2026).
    if (b && typeof b.id === "string" && UUID.test(b.id) && typeof b.ai === "string") {
      try {
        if (b.ai === "overview") await aiCheckinOverview(b.id);
        else await aiCheckinNotes(b.id, b.ai === "all" ? null : b.ai);
      } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : "AI fill failed" }, { status: 400 });
      }
      const lead = await getLead(b.id);
      if (!lead) return Response.json({ error: "Customer not found" }, { status: 404 });
      return Response.json({ lead });
    }
    if (b && typeof b.id === "string" && UUID.test(b.id) && b.notes && typeof b.notes === "object") {
      const lead = await setCustomerNotes(b.id, b.notes as Record<string, unknown>);
      if (!lead) return Response.json({ error: "Customer not found" }, { status: 404 });
      return Response.json({ lead });
    }
    if (!b || typeof b.id !== "string" || !UUID.test(b.id) || !isCustomerStatus(b.status)) {
      return Response.json({ error: "Invalid request" }, { status: 400 });
    }
    let call: { at: string; timeZone: string } | null = null;
    if (b.call) {
      const c = b.call as Record<string, unknown>;
      const at =
        typeof c.date === "string" && typeof c.time === "string" && typeof c.timeZone === "string"
          ? zonedTimeToIso(c.date, c.time, c.timeZone)
          : null;
      if (!at) return Response.json({ error: "Pick a valid date, time and time zone." }, { status: 400 });
      call = { at, timeZone: c.timeZone as string };
    }
    let sale: CustomerSale | null = null;
    if (b.sale && typeof b.sale === "object") {
      const s = b.sale as Record<string, unknown>;
      const money = (v: unknown) => {
        const n = Math.round(Number(String(v ?? "").replace(/[$,\s]/g, "")) * 100) / 100;
        return String(v ?? "").trim() && Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? n : null;
      };
      const price = money(s.price);
      const cash = money(s.cash);
      if (!price) return Response.json({ error: "Enter the total price they closed for." }, { status: 400 });
      if (cash === null) return Response.json({ error: "Enter the cash collected." }, { status: 400 });
      if (cash > price) return Response.json({ error: "Cash collected can't be more than the total price." }, { status: 400 });
      const split = typeof s.split === "string" ? s.split.trim().slice(0, 2000) : "";
      sale = { price, cash, split: split || null };
    }
    try {
      const lead = await setCustomerStatus(b.id, b.status, sessionActor(session), call, sale);
      if (!lead) return Response.json({ error: "Lead not found" }, { status: 404 });
      return Response.json({ lead });
    } catch (e) {
      if (e instanceof NotACustomerError) return Response.json({ error: e.message }, { status: 400 });
      throw e;
    }
  });
}
