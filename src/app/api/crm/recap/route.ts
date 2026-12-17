import { timingSafeEqual } from "node:crypto";

import { dailyRecap } from "@/lib/crm/recap";

// The nightly recap text for Discord (owner, Dec 16 2026; see recap.ts).
// Zapier's "Daily sales recap" workflow calls it with header
// x-recap-key: <DAILY_RECAP_KEY>. Optional ?day=YYYY-MM-DD (Eastern).
export async function GET(request: Request) {
  const key = process.env.DAILY_RECAP_KEY ?? "";
  const given = request.headers.get("x-recap-key") ?? "";
  const ok = key.length >= 16 && given.length === key.length && timingSafeEqual(Buffer.from(given), Buffer.from(key));
  if (!ok) return Response.json({ error: "Not allowed" }, { status: 401 });
  const day = new URL(request.url).searchParams.get("day");
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return Response.json({ error: "Bad day" }, { status: 400 });
  const text = await dailyRecap(day ?? undefined);
  return Response.json({ text }, { headers: { "Cache-Control": "no-store" } });
}
