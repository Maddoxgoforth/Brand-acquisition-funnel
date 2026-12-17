import "server-only";

type Row = Record<string, unknown>;
type QueryFn = (text: string, params?: unknown[]) => Promise<Row[]>;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS crm_leads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source text NOT NULL,
    name text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    phone_e164 text,
    email text NOT NULL DEFAULT '',
    extra jsonb NOT NULL DEFAULT '{}'::jsonb,
    status text NOT NULL DEFAULT 'new',
    notes text NOT NULL DEFAULT '',
    call_count integer NOT NULL DEFAULT 0,
    last_called_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Running count of the order leads were added in, including their order
  // inside one import. Dial lists are worked oldest-first by this.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS seq bigserial`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS appointment_at timestamptz`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS appointment_tz text`,
  // Optional link to a recording of the closing call (Loom, Drive, Fathom…).
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS recording_url text`,
  // Speed to lead: when someone first called the lead or moved it out of
  // To dial. Backfilled from history for leads worked before this existed.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS first_contact_at timestamptz`,
  // Free-course leads who opt in again: how many times in total, and when the
  // latest one was. The speed-to-lead timer restarts from the latest opt-in.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS opt_in_count integer NOT NULL DEFAULT 1`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS last_opt_in_at timestamptz`,
  // Ad tracking for opt-ins: utm_* params, fbclid, Meta's _fbc/_fbp browser
  // ids, IP and user agent (the last four are only used server-side, to send
  // conversions to Meta's Conversions API).
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS attribution jsonb NOT NULL DEFAULT '{}'::jsonb`,
  // Who is working the lead: set by their first call, or by Claim in the
  // lead panel. Name is copied so it still shows if the account is removed.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS claimed_by_id text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS claimed_by_name text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS claimed_at timestamptz`,
  // Closes: plan (monthly / yearly / builder_yearly), what it's worth, when and by whom.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS close_plan text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS close_amount integer`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS closed_at timestamptz`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS closed_by_id text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS closed_by_name text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS payment_proof_id uuid`,
  // Closes from before these columns: when and by whom, from the history.
  `UPDATE crm_leads l
   SET closed_at = c.created_at, closed_by_id = c.actor_id, closed_by_name = c.actor_name
   FROM (SELECT DISTINCT ON (lead_id) lead_id, actor_id, actor_name, created_at
         FROM crm_events WHERE type = 'status' AND data->>'to' = 'closed'
         ORDER BY lead_id, created_at DESC) c
   WHERE l.id = c.lead_id AND l.status = 'closed' AND l.closed_at IS NULL`,
  // Payment screenshots for closes (small JPEGs, resized in the browser).
  `CREATE TABLE IF NOT EXISTS crm_payment_proofs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id uuid REFERENCES crm_leads (id) ON DELETE CASCADE,
    mime text NOT NULL,
    data bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Leads worked before claiming existed go to whoever called them first
  // (skipping any lead with claim history, so a release stays released).
  `UPDATE crm_leads l
   SET claimed_by_id = c.actor_id, claimed_by_name = c.actor_name, claimed_at = c.created_at
   FROM (SELECT DISTINCT ON (lead_id) lead_id, actor_id, actor_name, created_at
         FROM crm_events WHERE type = 'call' AND actor_id IS NOT NULL
         ORDER BY lead_id, created_at) c
   WHERE l.id = c.lead_id AND l.claimed_by_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM crm_events x WHERE x.lead_id = l.id AND x.type = 'claim')`,
  `UPDATE crm_leads l SET first_contact_at = e.first
   FROM (SELECT lead_id, min(created_at) AS first FROM crm_events
         WHERE type IN ('call', 'status') GROUP BY lead_id) e
   WHERE l.id = e.lead_id AND l.first_contact_at IS NULL`,
  `CREATE INDEX IF NOT EXISTS crm_leads_source_idx ON crm_leads (source, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS crm_leads_phone_idx ON crm_leads (phone_e164)`,
  `CREATE TABLE IF NOT EXISTS crm_events (
    id bigserial PRIMARY KEY,
    lead_id uuid NOT NULL REFERENCES crm_leads (id) ON DELETE CASCADE,
    type text NOT NULL,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS crm_events_lead_idx ON crm_events (lead_id, created_at DESC)`,
  // Who did it: "owner", a crm_users id, or "website"/"webhook" for leads
  // that came in on their own. Name is copied so history survives deletes.
  `ALTER TABLE crm_events ADD COLUMN IF NOT EXISTS actor_id text`,
  `ALTER TABLE crm_events ADD COLUMN IF NOT EXISTS actor_name text`,
  `CREATE INDEX IF NOT EXISTS crm_events_type_idx ON crm_events (type, created_at DESC)`,
  // First-party page tracking for the dashboard's funnel numbers: one row per
  // visitor per funnel step (see /api/track). No personal data.
  `CREATE TABLE IF NOT EXISTS site_events (
    id bigserial PRIMARY KEY,
    visitor_id text NOT NULL,
    funnel text NOT NULL,
    step text NOT NULL,
    campaign text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS site_events_funnel_idx ON site_events (funnel, step, created_at DESC)`,
  // Team accounts. status: pending (signed up, waiting for the owner),
  // active, or disabled (access removed).
  `CREATE TABLE IF NOT EXISTS crm_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    name text NOT NULL DEFAULT '',
    password_hash text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    created_at timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
  )`,
  // Which parts of the CRM this person can see (set by the owner).
  `ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS can_applications boolean NOT NULL DEFAULT true`,
  `ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS can_dial boolean NOT NULL DEFAULT true`,
  // The ⭐ Customers tab (owner, Dec 16 2026). On by default, so everyone who
  // had it keeps it.
  `ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS can_customers boolean NOT NULL DEFAULT true`,
  // Commission rates per team member, kept as a history so a new rate only
  // changes closes from then on. effective_from NULL = applies to every
  // close before the next rate (used for the first rate and "apply to past
  // closes too"). See pay.ts.
  `CREATE TABLE IF NOT EXISTS crm_commission_rates (
    id bigserial PRIMARY KEY,
    user_id text NOT NULL,
    monthly integer NOT NULL DEFAULT 0,
    yearly integer NOT NULL DEFAULT 0,
    effective_from timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS crm_commission_rates_user_idx ON crm_commission_rates (user_id)`,
  // Builder Yearly plan (added Nov 12 2026): $100 per close unless changed.
  `ALTER TABLE crm_commission_rates ADD COLUMN IF NOT EXISTS builder_yearly integer NOT NULL DEFAULT 100`,
  // Bounties the owner posts for the team: the next `target` closes (of a
  // plan) by team members pay `amount` commission each, instead of
  // (mode 'replace') or on top of (mode 'extra') the normal rate.
  `CREATE TABLE IF NOT EXISTS crm_bounties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL,
    description text NOT NULL DEFAULT '',
    plan text NOT NULL DEFAULT 'yearly',
    target integer NOT NULL,
    amount integer NOT NULL,
    mode text NOT NULL DEFAULT 'replace',
    starts_at timestamptz NOT NULL DEFAULT now(),
    ends_at timestamptz,
    ended_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Bonus rules: every `every_n` closes (of a plan) a team member makes
  // while the rule is on pays an extra `amount`.
  `CREATE TABLE IF NOT EXISTS crm_bonus_rules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    plan text NOT NULL DEFAULT 'yearly',
    every_n integer NOT NULL,
    amount integer NOT NULL,
    starts_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Manual commission lines (adjustments, + or -) and payouts the owner has
  // sent, per team member.
  `CREATE TABLE IF NOT EXISTS crm_pay_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL,
    kind text NOT NULL,
    amount integer NOT NULL,
    note text NOT NULL DEFAULT '',
    at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Calls to the Twilio number (leads calling back). One row per call, so
  // Twilio retries never notify twice. lead_id is null for unknown numbers.
  `CREATE TABLE IF NOT EXISTS crm_inbound_calls (
    call_sid text PRIMARY KEY,
    lead_id uuid REFERENCES crm_leads (id) ON DELETE SET NULL,
    from_number text NOT NULL,
    status text NOT NULL DEFAULT 'ringing',
    answered_by_name text,
    recording_sid text,
    recording_seconds integer,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // The lead's latest missed call back, until someone calls them or answers.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS missed_call_at timestamptz`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS missed_call_sid text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS missed_voicemail_sid text`,
  // The call happening with this lead right now (owner, Nov 22 2026: so
  // nobody moves a lead while a teammate is talking to them). Set when a
  // teammate dials or answers them, cleared when the call ends.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS live_call_sid text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS live_call_by_id text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS live_call_by_name text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS live_call_state text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS live_call_at timestamptz`,
  // The Twilio conference room the live call runs in, when listen-in is on
  // (owner, Dec 16 2026): others can join it to listen.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS live_call_room text`,
  // Owner switches (settings.ts).
  `CREATE TABLE IF NOT EXISTS crm_settings (
     key text PRIMARY KEY,
     value text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  // Blocked number (owner, Nov 22 2026): set on every lead with this phone.
  // Their calls to the Twilio number are rejected and the CRM won't dial them.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS blocked_at timestamptz`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS blocked_by_name text`,
  // Opt-in limit per IP (owner, Nov 24 2026): at most 3 accepted opt-ins per
  // IP address per hour, against bots flooding the form. Rows older than a
  // day are cleared as new ones come in.
  `CREATE TABLE IF NOT EXISTS crm_optin_ips (
    id bigserial PRIMARY KEY,
    ip text NOT NULL,
    allowed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS crm_optin_ips_ip_idx ON crm_optin_ips (ip, created_at DESC)`,
  // KPI strikes (owner, Nov 24 2026; see kpis.ts). period makes each automatic
  // strike unique (a date for dials, the week's Monday for plan mix); manual
  // strikes get a random one. Removed strikes stay for history.
  `CREATE TABLE IF NOT EXISTS crm_strikes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    kind text NOT NULL,
    period text NOT NULL,
    reason text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    removed_at timestamptz,
    removed_by text,
    UNIQUE (user_id, kind, period)
  )`,
  // One-time data changes: each runs once, recorded by id here.
  `CREATE TABLE IF NOT EXISTS crm_migrations (
    id text PRIMARY KEY,
    ran_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Owner, Nov 23 2026: merge the two past-lead lists into one ("Past leads"),
  // tag former mentorship applicants, and send every no-answer / not-
  // interested past lead back to To dial (logged in each lead's history).
  `WITH once AS (
     INSERT INTO crm_migrations (id) VALUES ('2026-11-23-merge-past-leads')
     ON CONFLICT (id) DO NOTHING RETURNING id
   ), logged AS (
     INSERT INTO crm_events (lead_id, type, data, actor_id, actor_name)
     SELECT id, 'status', jsonb_build_object('from', status, 'to', 'new'), 'owner', 'Owner'
     FROM crm_leads
     WHERE source IN ('dial_free_course', 'dial_high_ticket')
       AND status IN ('no_answer', 'no_answer_2', 'no_answer_3', 'not_interested')
       AND EXISTS (SELECT 1 FROM once)
     RETURNING 1
   )
   UPDATE crm_leads SET
     extra = CASE WHEN source = 'dial_high_ticket'
                  THEN coalesce(extra, '{}'::jsonb) || '{"List": "High-ticket mentorship"}'::jsonb
                  ELSE extra END,
     status = CASE WHEN status IN ('no_answer', 'no_answer_2', 'no_answer_3', 'not_interested')
                   THEN 'new' ELSE status END,
     source = 'dial_free_course',
     updated_at = now()
   WHERE source IN ('dial_free_course', 'dial_high_ticket')
     AND EXISTS (SELECT 1 FROM once)`,
  // Customers board (owner, Nov 24 2026; see customers.ts): the column, when
  // it moves itself to Check-in next, and when it last changed column.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_status text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_next_at timestamptz`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_moved_at timestamptz`,
  // Answers from the 7-day check-in call, keyed by CHECKIN_NOTE_FIELDS ids.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_notes jsonb NOT NULL DEFAULT '{}'::jsonb`,
  // When the mid/high-ticket strategy call is (required to move a customer
  // into a call-booked column; owner, Dec 16 2026) and the time zone it was
  // set in.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_call_at timestamptz`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_call_tz text`,
  // Mid/high-ticket close (owner, Dec 16 2026): total price sold for and cash
  // collected (both required to move into Mid- or High-ticket closed; cash
  // collected is what gets tracked), plus how payments were split (optional).
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_close_price numeric(10,2)`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_cash_collected numeric(10,2)`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_payment_split text`,
  // Who moved the customer into Mid/High-ticket closed, and when (their
  // commission is a % of cash collected; owner, Dec 16 2026).
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_closed_by_id text`,
  // 🤖 AI notes overview from the customer's calls (callReview.ts).
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_ai_overview jsonb`,
  // Which strategy call (mid_call / high_call) a No-show customer missed.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_noshow_from text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_closed_by_name text`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_closed_at timestamptz`,
  // When the 15-minute strategy call reminder went out (for cust_call_at).
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS cust_call_reminded_at timestamptz`,
  // Mid/high-ticket commission per team member: % of cash collected
  // (owner, Dec 16 2026). Edited on the Team tab.
  `CREATE TABLE IF NOT EXISTS crm_ticket_commission (
     user_id text PRIMARY KEY,
     mid_pct numeric(5,2) NOT NULL DEFAULT 0,
     high_pct numeric(5,2) NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT now()
   )`,
  // Mahamed's mid/high-ticket commission is 20% (owner, Dec 16 2026).
  `WITH once AS (
     INSERT INTO crm_migrations (id) VALUES ('2026-12-16-mahamed-ticket-commission')
     ON CONFLICT (id) DO NOTHING RETURNING id
   )
   INSERT INTO crm_ticket_commission (user_id, mid_pct, high_pct)
   SELECT '3ce838b2-910d-45b0-a9a1-bbb51ab397c0', 20, 20 FROM once
   ON CONFLICT (user_id) DO NOTHING`,
  `CREATE INDEX IF NOT EXISTS crm_leads_cust_idx ON crm_leads (cust_status, cust_next_at) WHERE cust_status IS NOT NULL`,
  // Every customer closed before the board existed joins it once: closed
  // within the last 7 days -> Closed · Base44 (check-in 7 days after the
  // sale); older -> straight to Check-in, quietly (no Slack/Discord ping for
  // the backlog). The closer becomes the claimer, as for new closes.
  `WITH once AS (
     INSERT INTO crm_migrations (id) VALUES ('2026-11-24-customers-board')
     ON CONFLICT (id) DO NOTHING RETURNING id
   )
   UPDATE crm_leads SET
     cust_status = CASE WHEN coalesce(closed_at, updated_at) > now() - interval '7 days'
                        THEN 'base44' ELSE 'checkin' END,
     cust_next_at = CASE WHEN coalesce(closed_at, updated_at) > now() - interval '7 days'
                         THEN coalesce(closed_at, updated_at) + interval '7 days' END,
     cust_moved_at = now(),
     claimed_by_id = coalesce(closed_by_id, claimed_by_id),
     claimed_by_name = CASE WHEN closed_by_id IS NOT NULL THEN closed_by_name ELSE claimed_by_name END,
     claimed_at = CASE WHEN closed_by_id IS NOT NULL AND closed_by_id IS DISTINCT FROM claimed_by_id
                       THEN now() ELSE claimed_at END
   WHERE status = 'closed' AND cust_status IS NULL
     AND EXISTS (SELECT 1 FROM once)`,
  // Affiliates (UGC creators who send people to the organic opt-in page with
  // their own link, owner's request Nov 15 2026). Separate accounts from the
  // team; see affiliates.ts. `code` is set when the owner approves them.
  `CREATE TABLE IF NOT EXISTS crm_affiliates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password_hash text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    code text UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    approved_at timestamptz,
    last_login_at timestamptz
  )`,
  // Commission per close for each plan, kept as history like the team's:
  // effective_from NULL covers every close before the next rate.
  `CREATE TABLE IF NOT EXISTS crm_affiliate_rates (
    id bigserial PRIMARY KEY,
    affiliate_id uuid NOT NULL,
    monthly integer NOT NULL DEFAULT 0,
    yearly integer NOT NULL DEFAULT 0,
    builder_yearly integer NOT NULL DEFAULT 0,
    effective_from timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS crm_affiliate_rates_aff_idx ON crm_affiliate_rates (affiliate_id)`,
  // Money the owner has paid an affiliate.
  `CREATE TABLE IF NOT EXISTS crm_affiliate_payouts (
    id bigserial PRIMARY KEY,
    affiliate_id uuid NOT NULL,
    amount integer NOT NULL,
    note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Which affiliate sent a lead (set only when their link created the lead).
  // The name is copied so it still shows if the affiliate is deleted.
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS affiliate_id uuid`,
  `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS affiliate_name text`,
  `CREATE INDEX IF NOT EXISTS crm_leads_affiliate_idx ON crm_leads (affiliate_id)`,
  // Mad Media partners (Nov 16 2026): people who sell Base44 with the owner's
  // AffiliateConsulting link plus their own subid. Their sales arrive through
  // the AffiliateConsulting webhook (/api/partner-webhook) and are matched on
  // subid. rates = commission per plan key (builder_monthly, ...).
  `CREATE TABLE IF NOT EXISTS crm_partners (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password_hash text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    subid text UNIQUE,
    rates jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    approved_at timestamptz,
    last_login_at timestamptz
  )`,
  // Every webhook event, the owner's own included (partner_id NULL). raw keeps
  // the whole body so fields can be re-read if the format turns out different.
  // commission = what the partner earns (negative for a reversal), fixed when
  // the event arrives.
  `CREATE TABLE IF NOT EXISTS crm_partner_events (
    id bigserial PRIMARY KEY,
    ext_id text NOT NULL UNIQUE,
    kind text NOT NULL,
    subid text NOT NULL DEFAULT '',
    partner_id uuid,
    plan_key text NOT NULL DEFAULT '',
    country text NOT NULL DEFAULT '',
    order_ref text NOT NULL DEFAULT '',
    payout numeric NOT NULL DEFAULT 0,
    commission numeric NOT NULL DEFAULT 0,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    received_at timestamptz NOT NULL DEFAULT now(),
    raw jsonb NOT NULL DEFAULT '{}'::jsonb
  )`,
  `CREATE INDEX IF NOT EXISTS crm_partner_events_partner_idx ON crm_partner_events (partner_id, occurred_at)`,
  // Temporary manual mode (Nov 16 2026): link_subid = the subid their links
  // use while AffiliateConsulting hasn't set up their own (e.g. the owner's
  // "mad-media"); their sales are then assigned by hand in the CRM, and
  // assigned_manually keeps those assignments when their subid changes.
  `ALTER TABLE crm_partners ADD COLUMN IF NOT EXISTS link_subid text`,
  `ALTER TABLE crm_partner_events ADD COLUMN IF NOT EXISTS assigned_manually boolean NOT NULL DEFAULT false`,
  // Partner payout details (Nov 16 2026). Bank numbers are only ever stored
  // encrypted (AES-256-GCM, PARTNER_PAYOUT_KEY; lib/crm/payoutDetails.ts);
  // the last 4 digits are kept in the clear to show "•••• 1234".
  // A partner's own marketing assets (links to their VSLs, webinars, ad
  // campaigns, Drive docs), shown on /partner/assets.
  // Partner payout batches (Nov 16 2026): sales are grouped into 5-day periods
  // (lib/crm/partnerBatches.ts works them out from crm_partner_events). A row
  // here exists once the owner approves a period: the amount is frozen then,
  // and paid_at is set when the owner marks it paid.
  `CREATE TABLE IF NOT EXISTS crm_partner_payout_batches (
    partner_id uuid NOT NULL REFERENCES crm_partners(id) ON DELETE CASCADE,
    period_start date NOT NULL,
    period_end date NOT NULL,
    amount numeric NOT NULL,
    sales int NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'approved',
    approved_at timestamptz NOT NULL DEFAULT now(),
    paid_at timestamptz,
    PRIMARY KEY (partner_id, period_start)
  )`,
  `CREATE TABLE IF NOT EXISTS crm_partner_assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id uuid NOT NULL REFERENCES crm_partners(id) ON DELETE CASCADE,
    kind text NOT NULL DEFAULT 'other',
    title text NOT NULL,
    url text NOT NULL,
    notes text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS crm_partner_payout_details (
    partner_id uuid PRIMARY KEY REFERENCES crm_partners(id) ON DELETE CASCADE,
    method text NOT NULL DEFAULT 'bank',
    holder_name text NOT NULL,
    bank_name text NOT NULL DEFAULT '',
    account_type text NOT NULL DEFAULT 'checking',
    routing_last4 text NOT NULL DEFAULT '',
    account_last4 text NOT NULL DEFAULT '',
    secret text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Dec 15 2026 (owner): mailing address + wire routing number (for wires)
  // and an optional Zelle name/phone. zelle: '' = not asked yet, 'yes', 'no'.
  // Asked in a popup on the partner portal (PayoutInfoPopup).
  `CREATE TABLE IF NOT EXISTS crm_partner_payout_extra (
    partner_id uuid PRIMARY KEY REFERENCES crm_partners(id) ON DELETE CASCADE,
    street text NOT NULL DEFAULT '',
    street2 text NOT NULL DEFAULT '',
    city text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT '',
    zip text NOT NULL DEFAULT '',
    wire_routing text NOT NULL DEFAULT '',
    zelle text NOT NULL DEFAULT '',
    zelle_name text NOT NULL DEFAULT '',
    zelle_phone text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Content dashboard (Nov 16 2026): every post published through
  // bundle.social with its latest stats per platform, daily snapshots, and
  // account-level daily stats. Filled by syncContent() (lib/crm/content.ts).
  `CREATE TABLE IF NOT EXISTS crm_content_posts (
    post_id text NOT NULL,
    platform text NOT NULL,
    team_id text NOT NULL,
    team_name text NOT NULL DEFAULT '',
    account text NOT NULL DEFAULT '',
    title text NOT NULL DEFAULT '',
    caption text NOT NULL DEFAULT '',
    format text NOT NULL DEFAULT 'Other',
    trial boolean NOT NULL DEFAULT false,
    posted_at timestamptz,
    permalink text NOT NULL DEFAULT '',
    thumb_url text NOT NULL DEFAULT '',
    video_seconds integer,
    views integer,
    likes integer,
    comments integer,
    shares integer,
    saves integer,
    stats_at timestamptz,
    synced_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (post_id, platform)
  )`,
  `CREATE TABLE IF NOT EXISTS crm_content_daily (
    post_id text NOT NULL,
    platform text NOT NULL,
    day date NOT NULL,
    views integer NOT NULL DEFAULT 0,
    likes integer NOT NULL DEFAULT 0,
    comments integer NOT NULL DEFAULT 0,
    shares integer NOT NULL DEFAULT 0,
    saves integer NOT NULL DEFAULT 0,
    PRIMARY KEY (post_id, platform, day)
  )`,
  `CREATE TABLE IF NOT EXISTS crm_content_accounts (
    account_id text NOT NULL,
    day date NOT NULL,
    platform text NOT NULL,
    username text NOT NULL DEFAULT '',
    team_name text NOT NULL DEFAULT '',
    avatar_url text NOT NULL DEFAULT '',
    followers integer NOT NULL DEFAULT 0,
    views integer NOT NULL DEFAULT 0,
    likes integer NOT NULL DEFAULT 0,
    comments integer NOT NULL DEFAULT 0,
    post_count integer NOT NULL DEFAULT 0,
    PRIMARY KEY (account_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS crm_content_sync (
    id integer PRIMARY KEY DEFAULT 1,
    started_at timestamptz,
    finished_at timestamptz,
    remaining integer NOT NULL DEFAULT 0,
    message text NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS crm_partner_payouts (
    id bigserial PRIMARY KEY,
    partner_id uuid NOT NULL,
    amount numeric NOT NULL,
    note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
];

export class CrmDbNotConfiguredError extends Error {
  constructor() {
    super(
      "CRM database is not configured. Set DATABASE_URL (see .env.example)."
    );
    this.name = "CrmDbNotConfiguredError";
  }
}

function connectionString() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
}

export function isDbConfigured() {
  return Boolean(connectionString()) || process.env.NODE_ENV !== "production";
}

async function connect(): Promise<QueryFn> {
  const url = connectionString();
  let run: QueryFn;

  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    run = async (text, params = []) => (await sql.query(text, params)) as Row[];
  } else if (process.env.NODE_ENV !== "production") {
    // Local development only: an embedded Postgres stored in ./.crm-dev-db so
    // `npm run dev` works without a Neon account. Never used on Vercel.
    const { PGlite } = await import("@electric-sql/pglite");
    const db = new PGlite("./.crm-dev-db");
    run = async (text, params = []) =>
      (await db.query(text, params)).rows as Row[];
  } else {
    throw new CrmDbNotConfiguredError();
  }

  for (const statement of SCHEMA) await run(statement);
  return run;
}

// Cached on globalThis so dev hot-reloads and warm serverless invocations
// reuse one connection and run the schema statements once.
const globalForCrm = globalThis as unknown as {
  crmQuery?: Promise<QueryFn>;
};

export async function query<T = Row>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  if (!globalForCrm.crmQuery) {
    globalForCrm.crmQuery = connect().catch((error) => {
      globalForCrm.crmQuery = undefined;
      throw error;
    });
  }
  const run = await globalForCrm.crmQuery;
  return (await run(text, params)) as T[];
}
