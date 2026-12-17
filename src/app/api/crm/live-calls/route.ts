import { crmRoute } from "@/lib/crm/api";
import { sendCallReminders } from "@/lib/crm/customers";
import { liveCalls } from "@/lib/crm/leads";

// Who is on the phone with whom right now, for the Dashboard (owner, Dec 16
// 2026). Everyone signed in to the CRM sees it.
export async function GET(request: Request) {
  return crmRoute(request, async () => {
    // The Dashboard polls this, so call reminders also go out while only
    // the Dashboard is open.
    await sendCallReminders().catch((e) => console.error("Call reminders failed", e));
    return Response.json({ calls: await liveCalls() }, { headers: { "Cache-Control": "no-store" } });
  });
}
