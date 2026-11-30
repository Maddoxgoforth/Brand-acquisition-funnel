import { crmRoute } from "@/lib/crm/api";
import { partnerAnalytics } from "@/lib/crm/partnerAnalytics";
import { readRange } from "../../../pay/range";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Owner only: one partner's sales, commission and the owner's profit for ?from=&to=.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return crmRoute(
    request,
    async () => {
      const { id } = await params;
      const range = readRange(request.url);
      if (!UUID.test(id) || !range) return Response.json({ error: "Invalid request" }, { status: 400 });
      const data = await partnerAnalytics(id, range.from, range.to);
      if (!data) return Response.json({ error: "Partner not found" }, { status: 404 });
      return Response.json(data, { headers: { "Cache-Control": "no-store" } });
    },
    { ownerOnly: true }
  );
}
