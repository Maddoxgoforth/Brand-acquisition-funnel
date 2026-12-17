import { crmRoute, readJson } from "@/lib/crm/api";
import { listenInEnabled, setSetting } from "@/lib/crm/settings";

// Owner switches. GET: anyone signed in (the Dashboard shows Listen buttons
// only when listen-in is on). POST { listenIn: boolean }: owner only.
export async function GET(request: Request) {
  return crmRoute(request, async () => Response.json({ listenIn: await listenInEnabled() }));
}

export async function POST(request: Request) {
  return crmRoute(
    request,
    async () => {
      const b = (await readJson(request)) as { listenIn?: unknown } | null;
      if (typeof b?.listenIn !== "boolean") return Response.json({ error: "Invalid request" }, { status: 400 });
      await setSetting("listen_in", b.listenIn ? "on" : "off");
      return Response.json({ listenIn: b.listenIn });
    },
    { ownerOnly: true }
  );
}
