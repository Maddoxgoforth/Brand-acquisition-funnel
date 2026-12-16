import { crmRoute } from "@/lib/crm/api";
import { liveCalls } from "@/lib/crm/leads";

// Who is on the phone with whom right now, for the Dashboard (owner, Dec 16
// 2026). Everyone signed in to the CRM sees it.
export async function GET(request: Request) {
  return crmRoute(request, async () =>
    Response.json({ calls: await liveCalls() }, { headers: { "Cache-Control": "no-store" } })
  );
}
