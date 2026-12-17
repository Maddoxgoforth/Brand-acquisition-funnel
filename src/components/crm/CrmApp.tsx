"use client";

import CallNowBadge, { AffiliateBadge } from "./CallNowBadge";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { logout } from "@/app/crm/actions";
import {
  OPT_IN_SOURCES,
  SOURCES,
  busyWithSomeoneElse,
  classifyField,
  type Access,
  type CustomerStatusId,
  customerStatusLabel,
  needsCallTime,
  needsCloseAmount,
  type Lead,
  type LeadEvent,
  type SourceId,
  type StatusId,
} from "@/lib/crm/constants";
import AddLeadsDialog from "./AddLeadsDialog";
import AppointmentDialog from "./AppointmentDialog";
import CloseDialog from "./CloseDialog";
import CustomerSaleDialog from "./CustomerSaleDialog";
import Board from "./Board";
import CallBar from "./CallBar";
import Analytics from "./Analytics";
import Dashboard from "./Dashboard";
import Leaderboard from "./Leaderboard";
import LeadDrawer, { type LeadPatch } from "./LeadDrawer";
import Affiliates from "./Affiliates";
import Content from "./Content";
import Team from "./Team";
import TeamPay from "./TeamPay";
import Customers from "./Customers";
import Kpis from "./Kpis";
import MyPay from "./MyPay";
import { crmFetch } from "./api";
import { armChime, playChime, soundSetting } from "./chime";
import { useDialer } from "./useDialer";

// Screens that load their own data (everything except the lead boards).
const PAGES = ["dashboard", "leaderboard", "kpis", "customers", "analytics", "pay", "team", "affiliates", "content", "mypay"] as const;
type Page = (typeof PAGES)[number];
type View = Page | SourceId;
const isPage = (view: View): view is Page => (PAGES as readonly string[]).includes(view);
type LeadCache = Partial<Record<SourceId, Lead[]>>;

const DIAL_LISTS = SOURCES.filter((s) => s.group === "dial");

// The Leads to dial page's Auto-dial switch, remembered per computer.
const AUTO_DIAL_KEY = "crm.autoDial";
const autoDialSetting = {
  subscribe(onChange: () => void) {
    window.addEventListener("storage", onChange);
    window.addEventListener(AUTO_DIAL_KEY, onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener(AUTO_DIAL_KEY, onChange);
    };
  },
  isOn: () => window.localStorage.getItem(AUTO_DIAL_KEY) === "1",
  set(on: boolean) {
    window.localStorage.setItem(AUTO_DIAL_KEY, on ? "1" : "0");
    window.dispatchEvent(new Event(AUTO_DIAL_KEY));
  },
};

// True when an earlier import left this lead's phone or email sitting in its
// extra info instead of the real field.
function hasMisfiledContact(lead: Lead) {
  if (lead.phone && lead.email) return false;
  return Object.keys(lead.extra).some((key) => {
    const field = classifyField(key);
    return (field === "phone" && !lead.phone) || (field === "email" && !lead.email);
  });
}

const POLL_MS = 10_000;

// The 7-day check-in script for the Customers board (a Claude doc; owner
// shares it with the team).
const CHECKIN_SCRIPT_URL = "https://claude.ai/artifact/X7PJBaRxTUBexdVLfCQfyr";

const tab = (active: boolean) =>
  `rounded-full px-4 py-2 text-sm font-bold transition-colors ${
    active ? "bg-accent text-white" : "text-muted hover:bg-background-elevated hover:text-foreground"
  }`;

// Owner-only pages live in the ☰ menu so the top bar stays short.
const OWNER_MENU = [
  { id: "analytics", label: "Analytics", icon: "📈", hint: "Funnel, cash, sales calls, speed to lead" },
  { id: "content", label: "Content", icon: "📊", hint: "Views and engagement on every post" },
  { id: "pay", label: "Team stats", icon: "💰", hint: "Commissions, bounties, payouts" },
  { id: "team", label: "Team", icon: "👥", hint: "Accounts, access, rates" },
  { id: "affiliates", label: "Affiliates", icon: "🤝", hint: "Creators and Mad Media partners" },
] as const;

export default function CrmApp({
  user,
}: {
  user: { role: "owner" | "member"; id: string; name: string; access: Access };
}) {
  const [view, setView] = useState<View>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [cache, setCache] = useState<LeadCache>({});
  // Bumped when a new opt-in arrives so the dashboard reloads its numbers.
  const [statsKey, setStatsKey] = useState(0);
  const [search, setSearch] = useState("");
  // Board filter: only leads claimed by this person.
  const [onlyMine, setOnlyMine] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [outcomeFor, setOutcomeFor] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"single" | "import" | null>(null);
  // The lead waiting for an appointment time before it can move columns.
  const [booking, setBooking] = useState<{ lead: Lead; kind: "appointment" | "callback" } | null>(null);
  // The lead waiting for its plan and payment screenshot before it can close.
  const [closing, setClosing] = useState<Lead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const repaired = useRef(new Set<SourceId>());
  // New free-course opt-ins that arrived while this page was open, and how
  // many each opt-in tab hasn't seen yet.
  const [arrived, setArrived] = useState<Lead[]>([]);
  const [unseen, setUnseen] = useState<Partial<Record<SourceId, number>>>({});
  // Accounts waiting for the owner's approval (owner only).
  const [pendingAccounts, setPendingAccounts] = useState(0);
  const [pendingAffiliates, setPendingAffiliates] = useState(0);
  const soundOn = useSyncExternalStore(
    soundSetting.subscribe,
    soundSetting.isOn,
    soundSetting.isOnServer
  );
  const viewRef = useRef<View>("dashboard");

  const source = isPage(view) ? null : view;
  const leads = source ? cache[source] : undefined;
  // Customers board (upsells after the Base44 sale): its own list, since its
  // leads come from every opt-in list.
  const [customers, setCustomers] = useState<Lead[] | null>(null);
  const selected =
    (view === "customers" ? customers : leads)?.find((l) => l.id === selectedId) ?? null;

  const report = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : "Something went wrong.");
  }, []);

  const putLead = useCallback((lead: Lead) => {
    setCache((c) => ({
      ...c,
      [lead.source]: c[lead.source]?.map((l) => (l.id === lead.id ? lead : l)),
    }));
    setCustomers((list) => list?.map((l) => (l.id === lead.id ? lead : l)) ?? list);
  }, []);

  // Load the Customers board and refresh it every 10 seconds while it's open.
  useEffect(() => {
    if (view !== "customers") return;
    let stopped = false;
    const load = () =>
      crmFetch<{ leads: Lead[] }>("/api/crm/customers")
        .then((data) => !stopped && setCustomers(data.leads))
        .catch((e) => !stopped && report(e));
    load();
    const timer = setInterval(() => !document.hidden && load(), 10_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [view, report]);

  // A customer waiting for its call time (Mid/High-ticket call booked) or
  // its sale (Mid/High-ticket closed) before it can move (owner, Dec 16 2026).
  const [customerAsk, setCustomerAsk] = useState<{ lead: Lead; status: CustomerStatusId } | null>(null);

  async function saveCustomerMove(lead: Lead, status: CustomerStatusId, extra: Record<string, unknown>) {
    try {
      const data = await crmFetch<{ lead: Lead }>("/api/crm/customers", {
        method: "POST",
        body: { id: lead.id, status, ...extra },
      });
      putLead(data.lead);
      setCustomerAsk(null);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Couldn't save.";
    }
  }

  async function moveCustomer(lead: Lead, status: CustomerStatusId) {
    if (busyWithSomeoneElse(lead, user.id)) {
      report(new Error(`${lead.liveCall!.byName} is on a call with ${lead.name || "this customer"} right now.`));
      return;
    }
    if (needsCallTime(status) || needsCloseAmount(status)) {
      setCustomerAsk({ lead, status });
      return;
    }
    setCustomers((list) => list?.map((l) => (l.id === lead.id ? { ...l, customerStatus: status } : l)) ?? list);
    try {
      const data = await crmFetch<{ lead: Lead }>("/api/crm/customers", {
        method: "POST",
        body: { id: lead.id, status },
      });
      putLead(data.lead);
    } catch (e) {
      setCustomers((list) => list?.map((l) => (l.id === lead.id ? lead : l)) ?? list);
      report(e);
    }
  }

  useEffect(() => {
    let cancelled = false;
    if (!isPage(view)) {
      const load = () =>
        crmFetch<{ leads: Lead[] }>(`/api/crm/leads?source=${view}`);
      load()
        .then(async (data) => {
          // Fix leads whose phone/email was filed under extra info, once per
          // list per visit, then show the corrected list.
          if (!repaired.current.has(view) && data.leads.some(hasMisfiledContact)) {
            repaired.current.add(view);
            await crmFetch("/api/crm/leads/repair", { method: "POST" });
            data = await load();
          }
          if (!cancelled) setCache((c) => ({ ...c, [view]: data.leads }));
        })
        .catch((e) => !cancelled && report(e));
    }
    return () => {
      cancelled = true;
    };
  }, [view, report]);

  // Reload the open list every 10 seconds so claims, calls (who's on the
  // phone with whom) and moves made by teammates show up without a refresh.
  useEffect(() => {
    if (isPage(view)) return;
    let stopped = false;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const data = await crmFetch<{ leads: Lead[] }>(`/api/crm/leads?source=${view}`);
        if (!stopped) setCache((c) => ({ ...c, [view]: data.leads }));
      } catch {
        // Try again next time.
      }
    }, 10_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [view]);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // Unlock audio on the first click or key press (browsers block sound
  // before that).
  useEffect(() => {
    window.addEventListener("pointerdown", armChime);
    window.addEventListener("keydown", armChime);
    return () => {
      window.removeEventListener("pointerdown", armChime);
      window.removeEventListener("keydown", armChime);
    };
  }, []);

  // Check for new free-course opt-ins every few seconds: add them to the
  // board, chime, and show a notice, with no refresh needed.
  const seesApplications = user.access.applications;
  useEffect(() => {
    if (!seesApplications) return;
    let cursor: string | null = null;
    let stopped = false;

    async function poll() {
      try {
        const query = cursor ? `?since=${encodeURIComponent(cursor)}` : "";
        const data = await crmFetch<{ cursor: string; leads: Lead[] }>(
          `/api/crm/leads/new${query}`
        );
        if (stopped) return;
        cursor = data.cursor;
        if (data.leads.length === 0) return;

        setCache((c) => {
          // Re-opt-ins are leads we already have; move them to the top with
          // their new status. Each lead goes to its own tab (organic / ads).
          const next = { ...c };
          for (const src of OPT_IN_SOURCES) {
            const current = c[src];
            const incoming = data.leads.filter((l) => l.source === src);
            if (!current || incoming.length === 0) continue;
            const updated = new Set(incoming.map((l) => l.id));
            next[src] = [...incoming, ...current.filter((l) => !updated.has(l.id))];
          }
          return next;
        });
        setArrived((a) => [...data.leads, ...a].slice(0, 5));
        setUnseen((u) => {
          const next = { ...u };
          for (const l of data.leads) {
            if (viewRef.current !== l.source) next[l.source] = (next[l.source] ?? 0) + 1;
          }
          return next;
        });
        if (viewRef.current === "dashboard" || viewRef.current === "analytics") {
          setStatsKey((k) => k + 1);
        }
        if (soundSetting.isOn()) playChime();
      } catch {
        // A missed check is fine; the next one catches up from the cursor.
      }
    }

    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [seesApplications]);

  // Let the owner know when someone is waiting for approval.
  useEffect(() => {
    if (user.role !== "owner") return;
    let stopped = false;
    const check = () =>
      crmFetch<{ team: { status: string }[] }>("/api/crm/team")
        .then((data) => {
          if (!stopped) {
            setPendingAccounts(data.team.filter((m) => m.status === "pending").length);
          }
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, 60_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [user.role]);

  function toggleSound() {
    const on = !soundOn;
    soundSetting.set(on);
    if (on) {
      armChime();
      playChime();
    }
  }

  const patchLead = useCallback(
    async (lead: Lead, patch: LeadPatch): Promise<LeadEvent[] | null> => {
      // Show the change straight away, then confirm with the server.
      const { appointment, ...fields } = patch;
      const leavingAppointment = fields.status && fields.status !== lead.status;
      if (!appointment) {
        putLead({
          ...lead,
          ...fields,
          ...(leavingAppointment ? { appointmentAt: null, appointmentTz: null } : {}),
        });
      }
      try {
        const data = await crmFetch<{ lead: Lead; events: LeadEvent[] }>(
          `/api/crm/leads/${lead.id}`,
          { method: "PATCH", body: patch }
        );
        putLead(data.lead);
        return data.events;
      } catch (e) {
        putLead(lead);
        report(e);
        return null;
      }
    },
    [putLead, report]
  );

  const handleCallEnded = useCallback(
    async (lead: Lead) => {
      setSelectedId(lead.id);
      setOutcomeFor(lead.id);
      try {
        const data = await crmFetch<{ lead: Lead }>(`/api/crm/leads/${lead.id}`);
        putLead(data.lead);
      } catch {
        // The call count refreshes next time the list loads.
      }
    },
    [putLead]
  );

  // Moving into "Appointment scheduled" or "Callback" (by drag or button)
  // first asks when; moving into Closed asks for the plan and payment proof.
  const changeStatus = useCallback(
    (lead: Lead, status: StatusId) => {
      if ((status === "appointment" || status === "callback") && lead.status !== status) {
        setBooking({ lead, kind: status });
        return Promise.resolve(null);
      }
      if (status === "closed" && lead.status !== "closed") {
        setClosing(lead);
        return Promise.resolve(null);
      }
      return patchLead(lead, { status });
    },
    [patchLead]
  );

  // A lead calling back was picked up in this tab: open their card.
  const handleAnswered = useCallback(
    (lead: Lead) => {
      putLead(lead);
      go(lead.source);
      setSelectedId(lead.id);
      setOutcomeFor(null);
    },
    [putLead]
  );
  const dialer = useDialer(handleCallEnded, handleAnswered);
  const canCall = dialer.state.phase === "idle";

  const claimLead = useCallback(
    async (lead: Lead, claim: boolean): Promise<LeadEvent[] | null> => {
      try {
        const data = await crmFetch<{ lead: Lead; events: LeadEvent[] }>(
          `/api/crm/leads/${lead.id}`,
          { method: "PATCH", body: { claim } }
        );
        putLead(data.lead);
        return data.events;
      } catch (e) {
        report(e);
        // Someone may have claimed it first: show who.
        crmFetch<{ lead: Lead }>(`/api/crm/leads/${lead.id}`)
          .then((data) => putLead(data.lead))
          .catch(() => {});
        return null;
      }
    },
    [putLead, report]
  );

  const blockLead = useCallback(
    async (lead: Lead, blocked: boolean): Promise<LeadEvent[] | null> => {
      try {
        const data = await crmFetch<{ lead: Lead; events: LeadEvent[] }>(
          `/api/crm/leads/${lead.id}`,
          { method: "PATCH", body: { blocked } }
        );
        putLead(data.lead);
        return data.events;
      } catch (e) {
        report(e);
        return null;
      }
    },
    [putLead, report]
  );

  // Calling claims an unclaimed lead (the server records it). Calling a lead
  // someone else claimed asks first.
  function callLead(lead: Lead) {
    if (
      lead.claimedById &&
      lead.claimedById !== user.id &&
      !window.confirm(`${lead.claimedByName || "Someone else"} claimed this lead. Call anyway?`)
    ) {
      return;
    }
    if (!lead.claimedById) {
      putLead({ ...lead, claimedById: user.id, claimedByName: user.name, claimedAt: new Date().toISOString() });
    }
    autoSeen.current.add(lead.id);
    setArmed(true);
    dialer.call(lead);
  }

  // ---- Auto-dial (Leads to dial only; owner, Dec 16 2026) -----------------
  // When it's on, finishing a call (picking its outcome, or closing the
  // panel) starts an 8-second countdown to the next lead in To dial: not
  // blocked, has a phone, nobody else on it or claiming it, not already
  // called or skipped in this session. Calls still go out one at a time, so
  // they never look like spam dialing. Remembered per computer.
  const autoDial = useSyncExternalStore(autoDialSetting.subscribe, autoDialSetting.isOn, () => false);
  const [nextUp, setNextUp] = useState<{ lead: Lead; at: number } | null>(null);
  // Set when a call starts (or auto-dial is turned on / a lead is skipped):
  // the next lead gets queued once this one is wrapped up.
  const [armed, setArmed] = useState(false);
  const [, setTick] = useState(0);
  const autoSeen = useRef(new Set<string>());
  function toggleAutoDial() {
    const on = !autoDial;
    autoDialSetting.set(on);
    setArmed(on);
    if (!on) setNextUp(null);
  }
  const autoDialHere = autoDial && DIAL_LISTS.some((s) => s.id === view);
  const autoReady = autoDialHere && armed && !nextUp && canCall && !outcomeFor && !booking && !closing && Boolean(leads);
  useEffect(() => {
    if (!autoReady || !leads) return;
    // Queued on the next tick so the board has the outcome the closer just picked.
    const t = setTimeout(() => {
      const next = leads.find(
        (l) =>
          l.status === "new" &&
          !l.blockedAt &&
          l.phone &&
          !l.liveCall &&
          (!l.claimedById || l.claimedById === user.id) &&
          (!onlyMine || l.claimedById === user.id) &&
          !autoSeen.current.has(l.id)
      );
      setArmed(false);
      if (next) setNextUp({ lead: next, at: Date.now() + 8000 });
    }, 0);
    return () => clearTimeout(t);
  }, [autoReady, leads, onlyMine, user.id]);
  useEffect(() => {
    if (!nextUp) return;
    if (!autoDialHere) {
      const t = setTimeout(() => setNextUp(null), 0);
      return () => clearTimeout(t);
    }
    const id = setInterval(() => {
      if (Date.now() >= nextUp.at) {
        clearInterval(id);
        const lead = nextUp.lead;
        setNextUp(null);
        autoSeen.current.add(lead.id);
        if (dialer.state.phase === "idle") callLead(lead);
      } else {
        setTick((t) => t + 1);
      }
    }, 250);
    return () => clearInterval(id);
    // callLead is recreated every render; the countdown only depends on nextUp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextUp, autoDialHere]);

  async function deleteLead(lead: Lead) {
    try {
      await crmFetch(`/api/crm/leads/${lead.id}`, { method: "DELETE" });
      setCache((c) => ({
        ...c,
        [lead.source]: c[lead.source]?.filter((l) => l.id !== lead.id),
      }));
      setSelectedId(null);
    } catch (e) {
      report(e);
    }
  }

  function go(next: View) {
    setView(next);
    if ((OPT_IN_SOURCES as readonly string[]).includes(next)) {
      setUnseen((u) => ({ ...u, [next]: 0 }));
    }
    setSearch("");
    setSelectedId(null);
  }

  // Jump to a lead's list and open it (e.g. from the callbacks list).
  function openLead(lead: Lead) {
    go(lead.source);
    setSelectedId(lead.id);
  }

  const inDialGroup = DIAL_LISTS.some((s) => s.id === view);
  const ownerPage = user.role === "owner" ? OWNER_MENU.find((m) => m.id === view) : undefined;
  const activeList = SOURCES.find((s) => s.id === source);

  return (
    <div className="flex h-screen flex-col">
      <header className="relative flex flex-wrap items-center gap-2 border-b border-border px-6 py-3">
        {user.role === "owner" ? (
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
            className={`relative -ml-2 mr-1 flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
              menuOpen || ownerPage ? "bg-accent/10 text-accent" : "text-foreground hover:bg-background-elevated"
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            {pendingAccounts + pendingAffiliates > 0 ? (
              <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-background" />
            ) : null}
          </button>
        ) : null}
        {menuOpen && user.role === "owner" ? (
          <>
            <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setMenuOpen(false)} />
            <div className="absolute left-4 top-full z-50 mt-2 w-80 rounded-2xl border border-border bg-background p-2 shadow-xl">
              <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-widest text-muted">Owner only</p>
              {OWNER_MENU.map((m) => {
                const badge = m.id === "team" ? pendingAccounts : m.id === "affiliates" ? pendingAffiliates : 0;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      go(m.id);
                      setMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      view === m.id ? "bg-accent/10" : "hover:bg-background-elevated"
                    }`}
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-background-elevated text-lg">{m.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-bold ${view === m.id ? "text-accent" : ""}`}>{m.label}</span>
                      <span className="block truncate text-xs text-muted">{m.hint}</span>
                    </span>
                    {badge > 0 ? <span className="rounded-full bg-danger px-2 py-0.5 text-xs font-bold text-white">{badge}</span> : null}
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
        <p className="mr-4 text-lg font-extrabold">
          Mad Media <span className="text-accent">CRM</span>
        </p>
        <nav className="flex flex-wrap items-center gap-1">
          <button type="button" className={tab(view === "dashboard")} onClick={() => go("dashboard")}>
            Dashboard
          </button>
          <button type="button" className={tab(view === "leaderboard")} onClick={() => go("leaderboard")}>
            🏆 Leaderboard
          </button>
          {user.access.customers ? (
            <button type="button" className={tab(view === "customers")} onClick={() => go("customers")}>
              ⭐ Customers
            </button>
          ) : null}
          {user.role === "owner" || user.access.dial ? (
            <button type="button" className={tab(view === "kpis")} onClick={() => go("kpis")}>
              🎯 KPIs
            </button>
          ) : null}
          {user.access.applications
            ? OPT_IN_SOURCES.map((src) => (
                <button key={src} type="button" className={tab(view === src)} onClick={() => go(src)}>
                  {SOURCES.find((s) => s.id === src)!.label}
                  {(unseen[src] ?? 0) > 0 ? (
                    <span className="ml-2 rounded-full bg-danger px-2 py-0.5 text-xs text-white">
                      {unseen[src]} new
                    </span>
                  ) : null}
                </button>
              ))
            : null}
          {user.access.dial ? (
            <button
              type="button"
              className={tab(inDialGroup)}
              onClick={() => !inDialGroup && go(DIAL_LISTS[0].id)}
            >
              Leads to dial
            </button>
          ) : null}
          {user.role === "member" ? (
            <button type="button" className={tab(view === "mypay")} onClick={() => go("mypay")}>
              💵 My pay
            </button>
          ) : null}
          {ownerPage ? (
            <span className={`${tab(true)} cursor-default`}>
              {ownerPage.icon} {ownerPage.label}
            </span>
          ) : null}
        </nav>
        <button
          type="button"
          onClick={toggleSound}
          className="ml-auto text-sm font-bold text-muted hover:text-foreground"
        >
          {soundOn ? "Sound on" : "Sound off"}
        </button>
        <span className="text-sm text-muted">{user.name}</span>
        <form action={logout}>
          <button type="submit" className="text-sm font-bold text-muted hover:text-foreground">
            Sign out
          </button>
        </form>
      </header>

      {error ? (
        <div className="flex items-center gap-4 bg-danger px-6 py-2 text-sm font-semibold text-white">
          <span>{error}</span>
          <button type="button" className="ml-auto underline" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {view === "content" && user.role === "owner" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Content onError={report} />
        </main>
      ) : view === "affiliates" && user.role === "owner" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Affiliates onPendingChange={setPendingAffiliates} onError={report} />
        </main>
      ) : view === "team" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Team onPendingChange={setPendingAccounts} onError={report} />
        </main>
      ) : view === "dashboard" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Dashboard
            me={user.id}
            refreshKey={statsKey}
            onError={report}
            onOpenLead={openLead}
            onListen={canCall ? dialer.listen : undefined}
            canJoinCalls={user.role === "owner"}
          />
        </main>
      ) : view === "leaderboard" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Leaderboard me={user.id} onError={report} />
        </main>
      ) : view === "customers" ? (
        <main className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-3 px-6 py-4">
            <p className="text-sm text-muted">
              {customers ? `${customers.length} customers. ` : ""}
              Everyone who bought Base44. They move to Check-in 7 days after the sale; call them with the{" "}
              <a href={CHECKIN_SCRIPT_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-accent hover:underline">
                check-in script
              </a>
              .
            </p>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={`rounded-full border px-4 py-2 text-sm font-bold ${
                  onlyMine ? "border-accent bg-accent text-white" : "border-border hover:border-accent"
                }`}
              >
                My customers
              </button>
              <input
                type="search"
                placeholder="Search name, phone, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-64 rounded-full border border-border px-4 py-2 text-sm outline-none focus:border-accent"
              />
            </div>
          </div>
          <Customers
            leads={customers}
            me={user.id}
            canCall={canCall}
            onlyMine={onlyMine}
            search={search}
            onOpen={(lead) => setSelectedId(lead.id)}
            onMove={moveCustomer}
            onCall={callLead}
          />
        </main>
      ) : view === "kpis" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Kpis isOwner={user.role === "owner"} onError={report} />
        </main>
      ) : view === "mypay" && user.role === "member" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <MyPay onError={report} />
        </main>
      ) : view === "pay" && user.role === "owner" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <TeamPay onError={report} />
        </main>
      ) : view === "analytics" && user.role === "owner" ? (
        <main className="flex-1 overflow-y-auto bg-background-elevated/40">
          <Analytics refreshKey={statsKey} onError={report} />
        </main>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-3 px-6 py-4">
            {inDialGroup ? (
              <div className="flex gap-1 rounded-full border border-border p-1">
                {DIAL_LISTS.map((list) => (
                  <button key={list.id} type="button" className={tab(view === list.id)} onClick={() => go(list.id)}>
                    {list.label}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="text-sm text-muted">
              {leads ? `${leads.length} leads. ` : ""}
              {activeList?.description}
            </p>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {inDialGroup ? (
                <button
                  type="button"
                  onClick={toggleAutoDial}
                  title="When a call ends and you've picked where the lead goes, the next lead in To dial is called after 8 seconds."
                  className={`rounded-full border px-4 py-2 text-sm font-bold ${
                    autoDial ? "border-emerald-600 bg-emerald-600 text-white" : "border-border hover:border-accent"
                  }`}
                >
                  🔁 Auto-dial: {autoDial ? "On" : "Off"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={`rounded-full border px-4 py-2 text-sm font-bold ${
                  onlyMine ? "border-accent bg-accent text-white" : "border-border hover:border-accent"
                }`}
              >
                My leads
              </button>
              <input
                type="search"
                placeholder="Search name, phone, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-64 rounded-full border border-border px-4 py-2 text-sm outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => setDialog("single")}
                className="rounded-full border border-border px-4 py-2 text-sm font-bold hover:border-accent"
              >
                Add lead
              </button>
              {user.role === "owner" ? (
                <a
                  href={`/api/crm/export?list=${source}`}
                  className="rounded-full border border-border px-4 py-2 text-sm font-bold hover:border-accent"
                  title="Download this list (name, email, phone, status) as a spreadsheet. Only you can see this."
                >
                  ⬇ Export
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => setDialog("import")}
                className="rounded-full bg-accent px-4 py-2 text-sm font-bold text-white hover:bg-accent-dim"
              >
                Import leads
              </button>
            </div>
          </div>

          {autoDialHere && nextUp ? (
            <div className="mx-6 mb-3 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm">
              <span className="font-bold text-emerald-900">
                🔁 Calling {nextUp.lead.name || nextUp.lead.phone} in {Math.max(0, Math.ceil((nextUp.at - Date.now()) / 1000))}s
              </span>
              <button
                type="button"
                onClick={() => setNextUp({ ...nextUp, at: Date.now() })}
                className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white"
              >
                Call now
              </button>
              <button
                type="button"
                onClick={() => {
                  autoSeen.current.add(nextUp.lead.id);
                  setNextUp(null);
                  setArmed(true);
                }}
                className="rounded-full border border-emerald-600 px-3 py-1 text-xs font-bold text-emerald-800"
              >
                Skip this lead
              </button>
              <button
                type="button"
                onClick={() => {
                  setNextUp(null);
                }}
                className="rounded-full border border-border px-3 py-1 text-xs font-bold text-muted"
              >
                Pause
              </button>
            </div>
          ) : autoDialHere && canCall && !outcomeFor ? (
            <div className="mx-6 mb-3 flex items-center gap-3 rounded-xl border border-border px-4 py-2 text-sm text-muted">
              🔁 Auto-dial is on.
              <button type="button" onClick={() => setArmed(true)} className="font-bold text-accent hover:underline">
                Start with the next lead
              </button>
            </div>
          ) : null}

          {leads ? (
            <Board
              leads={onlyMine ? leads.filter((l) => l.claimedById === user.id) : leads}
              me={user.id}
              search={search}
              canCall={canCall}
              onOpen={(lead) => {
                setSelectedId(lead.id);
                setOutcomeFor(null);
              }}
              onMove={(lead, status: StatusId) => changeStatus(lead, status)}
              onCall={callLead}
            />
          ) : (
            <p className="px-6 text-muted">Loading leads…</p>
          )}
        </main>
      )}

      {selected ? (
        <LeadDrawer
          key={selected.id}
          lead={selected}
          askOutcome={outcomeFor === selected.id}
          canCall={canCall}
          onClose={() => {
            setSelectedId(null);
            setOutcomeFor(null);
          }}
          onSave={(patch) => {
            if (patch.status) {
              setOutcomeFor(null);
              return changeStatus(selected, patch.status);
            }
            return patchLead(selected, patch);
          }}
          onReschedule={() =>
            setBooking({ lead: selected, kind: selected.status === "callback" ? "callback" : "appointment" })
          }
          onEditClose={() => setClosing(selected)}
          onDelete={() => deleteLead(selected)}
          onCall={() => callLead(selected)}
          me={user.id}
          isOwner={user.role === "owner"}
          onClaim={(claim) => claimLead(selected, claim)}
          onBlock={(blocked) => blockLead(selected, blocked)}
          onLeadUpdated={putLead}
          onError={report}
          onCustomerMove={view === "customers" ? (status) => moveCustomer(selected, status) : undefined}
        />
      ) : null}

      {booking ? (
        <AppointmentDialog
          key={booking.lead.id}
          lead={booking.lead}
          kind={booking.kind}
          onCancel={() => setBooking(null)}
          onConfirm={async (appointment) => {
            // Saved here rather than through patchLead so a problem shows
            // inside the dialog instead of behind it.
            try {
              const data = await crmFetch<{ lead: Lead }>(`/api/crm/leads/${booking.lead.id}`, {
                method: "PATCH",
                body: { status: booking.kind, appointment },
              });
              putLead(data.lead);
              setBooking(null);
              return null;
            } catch (e) {
              return e instanceof Error ? e.message : "Couldn't save the appointment.";
            }
          }}
        />
      ) : null}

      {customerAsk && needsCallTime(customerAsk.status) ? (
        <AppointmentDialog
          key={`${customerAsk.lead.id}-${customerAsk.status}`}
          lead={customerAsk.lead}
          strategy={{
            label: customerStatusLabel(customerAsk.status),
            at: customerAsk.lead.customerCallAt,
            timeZone: customerAsk.lead.customerCallTz,
          }}
          onCancel={() => setCustomerAsk(null)}
          onConfirm={(call) =>
            call ? saveCustomerMove(customerAsk.lead, customerAsk.status, { call }) : Promise.resolve("Pick the date and time of the call.")
          }
        />
      ) : null}

      {customerAsk && needsCloseAmount(customerAsk.status) ? (
        <CustomerSaleDialog
          key={`${customerAsk.lead.id}-${customerAsk.status}`}
          lead={customerAsk.lead}
          label={customerStatusLabel(customerAsk.status)}
          onCancel={() => setCustomerAsk(null)}
          onConfirm={(sale) => saveCustomerMove(customerAsk.lead, customerAsk.status, { sale })}
        />
      ) : null}

      {closing ? (
        <CloseDialog
          key={closing.id}
          lead={closing}
          onCancel={() => setClosing(null)}
          onConfirm={async (plan, screenshot) => {
            try {
              const data = await crmFetch<{ lead: Lead; discordProblem: string | null }>(
                `/api/crm/leads/${closing.id}/close`,
                { method: "POST", body: { plan, screenshot } }
              );
              putLead(data.lead);
              if (data.discordProblem) setError(data.discordProblem);
              setClosing(null);
              setOutcomeFor(null);
              return null;
            } catch (e) {
              return e instanceof Error ? e.message : "Couldn't save the close.";
            }
          }}
        />
      ) : null}

      {dialog && source ? (
        <AddLeadsDialog
          source={source}
          mode={dialog}
          onClose={() => setDialog(null)}
          onAdded={() => {
            // Reload so the new leads land in their proper place in the list.
            crmFetch<{ leads: Lead[] }>(`/api/crm/leads?source=${source}`)
              .then((data) => setCache((c) => ({ ...c, [source]: data.leads })))
              .catch(report);
          }}
        />
      ) : null}

      {arrived.length > 0 ? (
        <div className="fixed right-4 top-20 z-40 w-80 space-y-2">
          {arrived.map((lead) => (
            <div
              key={lead.id}
              className="flex items-start gap-3 rounded-2xl border border-accent bg-background p-4 shadow-xl"
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  go(lead.source);
                  setSelectedId(lead.id);
                  setArrived((a) => a.filter((l) => l.id !== lead.id));
                }}
              >
                <p className="text-xs font-bold uppercase tracking-widest text-accent">
                  {lead.source === "ad_free_course_application" ? "Ad · " : "Organic · "}
                  {lead.optInCount > 1
                    ? `Opted in again (${lead.optInCount}×)`
                    : "New free course opt-in"}
                </p>
                <p className="mt-1 truncate font-bold">{lead.name || "No name"}</p>
                <CallNowBadge lead={lead} />
                <AffiliateBadge lead={lead} className="ml-1" />
                <p className="truncate text-sm text-muted">
                  {lead.phone || lead.email}
                </p>
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setArrived((a) => a.filter((l) => l.id !== lead.id))}
                className="rounded-full px-2 text-lg text-muted hover:text-foreground"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <CallBar
        state={dialer.state}
        onAnswer={dialer.answer}
        onDecline={dialer.decline}
        onHangUp={dialer.hangUp}
        onToggleMute={dialer.toggleMute}
        onDismissError={dialer.clearError}
      />
    </div>
  );
}
