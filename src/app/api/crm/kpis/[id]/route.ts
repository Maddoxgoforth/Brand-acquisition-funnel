import { crmRoute } from "@/lib/crm/api";
import { kpiProfile } from "@/lib/crm/kpiProfile";
import { readRange } from "../../pay/range";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One person's KPI analytics for ?from=&to=. The owner can open anyone; a
// team member only their own.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return crmRoute(request, async (session) => {
    const { id } = await params;
    const range = readRange(request.url);
    if (!UUID.test(id) || !range) return Response.json({ error: "Invalid request" }, { status: 400 });
    const owner = session.role === "owner";
    const profile = owner || session.userId === id ? await kpiProfile(id, range.from, range.to, owner) : null;
    if (!profile) return Response.json({ error: "Not found" }, { status: 404 });
    return Response.json(profile, { headers: { "Cache-Control": "no-store" } });
  });
}
