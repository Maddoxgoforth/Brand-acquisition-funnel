import { crmRoute } from "@/lib/crm/api";
import { reviewCall } from "@/lib/crm/callReview";
import { canAccess } from "@/lib/crm/constants";
import { getLead, listEvents } from "@/lib/crm/leads";

type Context = { params: Promise<{ id: string; eventId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const maxDuration = 300;

// Runs (or re-runs) the AI review of one recorded call (owner, Dec 16 2026)
// and returns the lead's history with it.
export async function POST(request: Request, { params }: Context) {
  return crmRoute(request, async (session) => {
    const { id, eventId } = await params;
    const lead = UUID.test(id) ? await getLead(id) : null;
    if (!lead || !canAccess(session.access, lead.source) || !/^\d+$/.test(eventId)) {
      return Response.json({ error: "Call not found" }, { status: 404 });
    }
    const events = await listEvents(id);
    if (!events.some((e) => e.id === Number(eventId) && e.type === "call")) {
      return Response.json({ error: "Call not found" }, { status: 404 });
    }
    try {
      await reviewCall(Number(eventId), true);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : "Review failed" }, { status: 400 });
    }
    return Response.json({ events: await listEvents(id) });
  });
}
