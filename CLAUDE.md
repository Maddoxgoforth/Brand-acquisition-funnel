# CLAUDE.md

Guidance for Claude Code (and other AI assistants) working in this repository.

## What this is

A marketing/funnel site for **Maddox** — a 1-on-1 mentorship offer that
teaches teens/young adults to sell digital products using AI. (Maddox sells
digital products and uses AI as a tool in that business — he does not sell
"AI products" — keep that distinction in any new copy, with one explicit
exception: `/` (the free-course landing page) deliberately uses the
simplified term "AI digital products" throughout, per the site owner's
explicit request for that page specifically. Don't carry that simplified
term over to any other page without being told to.)

**Routing note:** `/` and `/apply` swapped roles from how this site originally
shipped. The free-course landing page (described right below) is now the
site's root/homepage — it's what `brandacquisition.co` shows. The original
long-form application funnel (VSL → Typeform → Cal.com) now lives at
`/apply` instead of `/`. The old `/free-course` URL permanently redirects to
`/` (see `next.config.ts`'s `redirects()`), so any existing ads/link-in-bio
traffic pointed at `/free-course` still lands correctly. If you're searching
this file for "the funnel" or "the VSL that leads to Typeform," that's now
`/apply`, not `/`.

- **`/` (the free-course landing page)** — see the `/free-course` bullet
  below for the full page breakdown; everything described there lives here
  now, just at the root path instead of `/free-course`.
- **`/apply` (the application funnel)** — a long vertical scroll of sections
  (hero → social proof → results → pitch → mentor bio → objection handling →
  FAQ → footer), ending in a repeated "Apply Now" CTA that opens an inline
  Typeform application after a Wistia video sales letter (VSL). This is the
  page that used to live at `/`.
- **`/thank-you`** — the page qualified applicants land on after booking a
  call for the **high-ticket** offer. It's a self-contained "watch these
  before your call" page: one main welcome/congrats video (`WelcomeVideo`),
  then five question-and-answer breakdown videos (`ObjectionVideos` — each
  answers a specific question the site owner supplies, framed as an FAQ
  rather than "limiting beliefs" even though that's the underlying intent),
  then more client results (`MoreResults`). Same theme/components as `/apply`.
- **`/thank-you-mid`** — the same post-booking page, but for applicants who
  book the **mid-ticket** offer instead. Identical layout/copy to
  `/thank-you` (same `ThankYouHero` and `MoreResults`, reused directly), but
  with its own `WelcomeVideoMid`/`ObjectionVideosMid` sections and their own
  real Wistia recordings, since the mid-ticket offer needed its own videos.
  Note the mid-ticket FAQ set is **six** questions (not five like
  `/thank-you`) and the wording differs slightly — see the `QUESTIONS` array
  in `ObjectionVideosMid.tsx` for the question text → media id mapping.
  Which page a given applicant lands on is decided by which Cal.com event
  type they booked (see "Conversion flow" below) — not by anything in this
  codebase.
- **`/offer`** — a self-contained sales page for the **low-ticket** offer
  ($50/month), which respondents land on directly from Typeform (no Cal.com
  call for this tier — it's a self-serve purchase). Structured like a
  classic long-form VSL sales page: hero with a "Watch This Video Now"
  eyebrow over a real Wistia VSL embed (`OfferHero`, media id
  `as0pb8rxza`), a `$50/Month` price label (the Whop embed below has
  `data-whop-checkout-hide-price="true"`, so nothing else on the page
  states the price), then the real Whop checkout embedded inline
  (`WhopCheckoutEmbed`, plan id `plan_LYj5o1sOR9YRW` — loads Whop's
  `js.whop.com/static/checkout/loader.js` and renders their widget
  directly in the page, id="checkout" on the
  wrapper), an "Everything Inside The Membership" bullet list
  (`OfferPitch`), a long stack of real proof reusing every dashboard/DM/
  view-count screenshot already on the site (`OfferResults`), an
  authority/credibility section reusing Maddox's real TikTok profile and
  headshot but with copy specific to the membership (`OfferAuthority` —
  deliberately not a reuse of the homepage's `Mentor.tsx`, since that
  component's copy pitches 1-on-1 coaching, which this $50/mo tier does
  not include), and a closing push (`OfferClose`). A `CtaButton` repeats
  after every section to keep a buy CTA within reach while scrolling —
  each one has deliberately different label/subtext copy ("CLAIM YOUR
  SPOT", "START YOUR OWN RESULTS", "BE THE NEXT SUCCESS STORY", etc.)
  rather than repeating the same line down the page. Only the hero has the
  actual embedded checkout; every other buy button is an `href="#checkout"`
  anchor link that scrolls up to it — same pattern as the homepage's
  `CtaButton`s all pointing at `#apply` on the embedded Typeform.
- **`/content-audit`** — a standalone lead-gen quiz funnel, unrelated to the
  Typeform/Cal.com flow above. Visitors answer a 9-question quiz
  (`src/components/content-audit/Quiz.tsx`, questions defined in
  `questions.ts` — niche and goal are open-ended textareas for specificity,
  the rest are quick-tap selects); question 5 collects name/email/phone. On
  the final answer it POSTs to `src/app/api/content-audit/route.ts`, which
  calls OpenAI to generate a personalized "game plan" (niche + content ideas
  + 3 high-ticket product ideas, schema-validated with Zod) and pushes the
  lead + that generated content into ConvertKit (Kit) as subscriber custom
  fields, subscribing them to a form that triggers the site owner's own
  email automation. The result renders directly on the page
  (`GamePlanResult.tsx`) so the visitor sees it immediately, not just via
  email, followed by a link to `/content-audit/hooks` (a free "100+ viral
  hook templates" download page — the real PDF, `public/downloads/viral-hooks.pdf`,
  with a short text preview of the first few hooks pulled from that file
  and a real download link), a "Real Client Results" section with real
  testimonial screenshots (two Shopify sales dashboards, plus a before/after
  pair of the same creator's TikTok view counts — `public/images/testimonial-*`),
  and a final CTA back to `/apply` (the top of the application funnel,
  where the VSL is — deliberately not `/apply#apply`, so visitors watch the
  VSL instead of jumping straight to the Typeform). A `RecentActivityToast` client
  component also mounts on this page only: every 45-90s (randomized) it
  slides in a "[First name] [Last name] just got their free content audit"
  notice at the top of the viewport for 5s, then hides. Names are a
  hardcoded random pool (`FIRST_NAMES`/`LAST_NAMES` in
  `RecentActivityToast.tsx`), not real signups — purely a social-proof
  FOMO widget, same pattern as tools like Fomo/Proof. See "Content-audit
  setup" below for what has to be configured outside this repo before the
  quiz itself works.
- **`/free-course` (now `/`, see the routing note above)** — a separate,
  self-contained long-form landing page for
  a free-course giveaway tied to a paid partnership with **Base44**
  (an AI app builder — Base44 compensates the site owner for driving
  people to it; see the disclosure text in `FreeCourseClose.tsx`). Not part
  of the Typeform/Cal.com funnel at all — it's a standalone acquisition page,
  reached via ads/link-in-bio, following the same long-form structure as a
  reference page the site owner modeled it on (hero → what's included →
  "how is this free" → why-the-skill-matters grid → 3-step system →  module
  grid → tools list → 3-step access → results/testimonials → FAQ → final
  offer card), with copy rewritten around personal branding + selling
  "AI digital products" (see the note in "What this is" above about how
  this simplified term differs from the rest of the site's positioning).
  Every CTA on the page is a `FreeCourseCta`
  button (`src/components/ui/FreeCourseCta.tsx`, a client component), never
  a plain link — clicking any of them opens the same modal with a
  name/email/phone form (with a required consent checkbox), not a Typeform.
  On submit it POSTs to `/api/free-course-lead`
  (`src/app/api/free-course-lead/route.ts`), which validates the fields and
  forwards the lead directly to a **Discord webhook** as an embed — see
  "Free-course lead setup" below for how to configure that. The VSL is a
  real Wistia embed (`WistiaEmbed`, media id `mmgcz1a9lr`, `aspect={0.5625}`
  since the real video is portrait, not landscape — see `WistiaEmbed`'s
  optional `aspect` prop, added for exactly this; every other real video on
  the site keeps the default 16:9). Every other video on this page is still
  an `EmbedPlaceholder` (`src/components/ui/EmbedPlaceholder.tsx`, supports
  `"video"` / `"square"` / `"vertical"` aspect ratios) since no other real
  Wistia recordings exist for this page yet. The results section reuses real proof
  images already on the site rather than fabricating new testimonial
  screenshots for this page. The $4,000 course-value figure used throughout
  this page is the real Creator Blueprint high-ticket price; don't change
  it without being asked.
- **`/free-course/build`** — a bonus tutorial page for students who are
  already in the free course, not linked from the main site nav or any CTA;
  the site owner shares this URL manually once someone opts in. It's a
  step-by-step, copy-paste workshop ("Creator OS, the Workshop Edition")
  that walks the student through building their own Base44 app: a genuine
  life-operating-system dashboard with six rooms (Money, Health, Calendar,
  Goals, Habits, Why — not narrowed to just content/business tracking),
  plus a Base44 Superagent that texts them morning and evening and logs
  their answers back into the dashboard. The site owner's own business
  model (selling digital products with AI) is only plugged in where the
  build generically referenced "this business" — the Calendar room's daily
  work block — everything else (Money, Health, Habits, Why) stays general
  life-tracking so the tool is useful daily regardless of where someone is
  in building their business. Built-in retention mechanics worth knowing
  about if you touch this file: a single 0-100 "Momentum Score" blending
  streak/goal/habit progress into one daily number, a tracked best-streak-
  ever record, an 8pm evening nudge text if the morning check-in was
  missed, and streak-milestone texts (7/30/60/90 days or a new personal
  best) — these are the two explicit exceptions to the "no automatic
  summaries" rule baked into the foundation paste itself. Each step is a
  `Card` containing one or more `CopyBlock`s (`src/components/ui/CopyBlock.tsx`,
  a client component with a copy-to-clipboard button) holding the exact
  prompt text to paste into Base44 — the prompts themselves are hardcoded
  in a `STEPS` array in `CreatorOsSteps.tsx`, matching the project's "copy
  lives in arrays" convention. This exists because Base44 reviews partner
  activation/retention (see the Base44 partnership playbook discussed when
  this page was built): a tangible, repeatedly-used build drives both far
  better than handing someone a login and a video library.
- **`/free-course/confirmation`** — the page a visitor lands on immediately
  after submitting the `FreeCourseCta` lead form. `FreeCourseCta.tsx` calls
  `router.push("/free-course/confirmation")` (via `next/navigation`'s
  `useRouter`) right after a successful `/api/free-course-lead` POST, in
  the same `handleSubmit` branch that sets `status` to `"success"` — the
  modal's inline "you're in" message still renders as a brief fallback
  during that navigation. The confirmation VSL itself is real:
  `FreeCourseConfirmationHero.tsx` uses `WistiaEmbed`
  with media id `f54m0unjn2` (`aspect={0.5625}`, portrait, same as the `/`
  VSL) — its own `wistia-player[media-id="f54m0unjn2"]` blur-placeholder
  rule lives in `globals.css` right after `mmgcz1a9lr`'s. Structure,
  in page order: `FreeCourseConfirmationHero.tsx` (eyebrow, then the big
  "We'll Call You Within The Next 5 Minutes" headline and its supporting
  "keep your phone nearby" line, then "Watch This Video To Confirm Your
  Spot" above the real VSL — the 5-minutes callout leads the page,
  not the video) → `FreeCourseConfirmationNextSteps.tsx` (3 numbered cards: answer
  the call, get set up live, get instant access) → `FreeCoursePitch.tsx`
  (reused as-is from `/` — the "what's included" list plus the $4,000
  struck-through / FREE-in-green price block) →
  `FreeCourseConfirmationPhases.tsx` (7 numbered phase cards: Introduction,
  Mindset, Set Up Your AI Tools, Create Your First Videos, Learn How To
  Create Good Content, Create Your Digital Product, Sell To Your Audience
  And Scale) → `FreeCourseConfirmationHowFree.tsx` ("Wait, How Is This
  Free?" — same Base44-partnership explanation as `FreeCoursePartnership.tsx`
  on `/`, but with no `FreeCourseCta` button, since this page has none) →
  `FreeCourseConfirmationResults.tsx` (every real proof image on the site —
  the full set, matching `/offer`'s `OfferResults.tsx`) →
  `FreeCourseConfirmationClosing.tsx` ("That's it. Now keep your phone
  close. Your coach will call you to set you up while you wait.").

It is built to be deployed on Vercel (see `AGENTS.md` — the Next.js version
in this repo is newer than most training data; consult
`node_modules/next/dist/docs/` before assuming an API).

Original reference design: a live Vercel deployment the site owner shared as
screenshots (mobile Chrome captures). Every video on the site is a real
Wistia embed via the shared `WistiaEmbed` component (`src/components/ui/WistiaEmbed.tsx`,
takes a `mediaId` prop): the `/apply` VSL (`p3h2xpk8hb`), the `/thank-you` welcome
video (`872u3hcmss`), and its five question-breakdown videos (see the
`QUESTIONS` array in `ObjectionVideos.tsx` for the question text → media id
mapping), plus the `/thank-you-mid` welcome video (`hyjp4f2ars`) and its own
six question-breakdown videos (see `ObjectionVideosMid.tsx`), the
`/offer` VSL (`as0pb8rxza`), and the `/` (free-course) VSL (`mmgcz1a9lr`,
portrait). The `/apply`
application form is a real inline Typeform (`TypeformEmbed`, form id
`zKqvPAGW`) — see "Conversion flow" below for how a visitor moves from `/apply`
through Typeform, to Cal.com, to `/thank-you`.

The results/mentor proof images on all three pages (Shopify dashboards, DM
screenshot, TikTok profile, mentor headshot, `/thank-you`'s JJVending
dashboard and Derek's 4 TikTok clips, `/content-audit`'s three
`testimonial-*` results cards) are **real cropped screenshots** the
site owner provided, stored in `public/images/` and rendered via
`next/image`. There used to be a `src/components/mocks/` folder with
hand-built CSS/SVG recreations of this UI as a stand-in before the real
screenshots existed — that folder is gone now that real assets are wired
in; don't recreate it unless a new proof point needs a mock before its real
screenshot is available.

## Conversion flow

1. Visitor lands on `/apply`, watches the VSL, fills out the inline Typeform.
2. Typeform's own logic (configured in the site owner's Typeform account,
   not in this codebase) routes respondents one of three ways: high-ticket
   and mid-ticket qualifiers each get a Cal.com booking link (different
   links per tier); low-ticket qualifiers instead get redirected straight
   to `/offer` — no call to book, since it's a self-serve monthly purchase.
3. After booking, each Cal.com **Event Type** needs its own **Advanced →
   "Redirect on booking"** setting pointing at the matching page on this
   site: the high-ticket event type → `/thank-you`, the mid-ticket event
   type → `/thank-you-mid`. Both are Cal.com dashboard settings, not
   anything this codebase controls. If either page ever moves or the domain
   changes, both Cal.com settings need updating.
4. `/thank-you` (or `/thank-you-mid`) plays a few objection-breakdown
   videos and shows more results while they wait for the call. `/offer`
   instead pitches the $50/mo membership directly with a VSL and repeated
   buy CTAs — see the `/offer` bullet above.

## Stack

- **Next.js 16** (App Router, Turbopack), React 19, TypeScript
- **Tailwind CSS v4** (CSS-first config via `@theme inline` in
  `src/app/globals.css` — there is no `tailwind.config.ts`)
- No database, no auth. `/`, `/apply`, `/thank-you`, `/thank-you-mid`, and
  `/offer` are fully static. `/content-audit` is the one exception: it has a
  real server-side API route (`/api/content-audit`) that calls OpenAI and
  ConvertKit — see "Content-audit setup" below.
- Font: `next/font/google` Geist, loaded once in `src/app/layout.tsx`.

## Dev workflow

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build; also runs the TypeScript check
npm run lint    # eslint (flat config in eslint.config.mjs)
```

There is no test suite. Before calling a change done:
1. `npm run lint` and `npm run build` must pass cleanly.
2. For anything visual, run `npm run dev` and actually look at the page
   (desktop **and** narrow/mobile width — this design is mobile-first and the
   whole page lives inside one centered `max-w-xl` column even on desktop).
3. If you touch `Faq.tsx`, verify the accordion still opens/closes — it's the
   only stateful interaction on the page.

## Structure and conventions

```
src/app/
  layout.tsx              # root layout: font, <html>/<body>, metadata (applies to every route)
  globals.css             # Tailwind import + design tokens (@theme inline) + the
                          # wistia-player :not(:defined) placeholder rule
  page.tsx                 # the free-course landing page ("/"), the site's root/homepage
  apply/page.tsx            # the application funnel ("/apply"): one <SectionComponent />
                            # per section, in scroll order — this is "the funnel" that used
                            # to live at "/" before the routing swap (see note up top)
  opengraph-image.tsx       # generated share-card image for "/" (Next's file convention)
  thank-you/page.tsx        # the high-ticket post-booking page ("/thank-you"), same pattern
  thank-you-mid/page.tsx    # the mid-ticket post-booking page ("/thank-you-mid") — identical
                            # layout, its own Welcome/Objection video sections with their
                            # own real Wistia recordings (six FAQ videos, not five)
  offer/page.tsx            # the low-ticket ($50/mo) sales page ("/offer")
  content-audit/page.tsx    # the lead-gen quiz page ("/content-audit")
  content-audit/hooks/page.tsx # free "100+ viral hook templates" download page
  api/content-audit/route.ts # POST handler: OpenAI game-plan generation + ConvertKit upsert
src/components/
  ui/                     # generic, content-agnostic primitives
  sections/               # one file per page section; funnel, both thank-you pages, and
                          # /offer's sections (Offer*.tsx) all live here, matching their
                          # page.tsx order
  content-audit/          # Quiz.tsx, questions.ts, GamePlanResult.tsx — scoped to
                          # /content-audit only, not shared with the rest of the site
src/types/wistia.d.ts      # JSX.IntrinsicElements augmentation for <wistia-player>
public/images/             # real proof screenshots (Shopify dashboards, DM
                            # thread, TikTok profile, mentor headshot,
                            # content-audit testimonial-* cards), cropped
                            # tight and rendered via next/image
public/downloads/          # real downloadable lead-magnet files, e.g.
                            # viral-hooks.pdf served from /content-audit/hooks
```

- **Sections are Server Components by default.** Only `Faq.tsx` has
  `"use client"` (it needs `useState` for the accordion). Keep new
  interactive bits scoped to the smallest client component possible rather
  than marking a whole section client-side.
- **Section anatomy**: every section is `<section className="py-16"><Container>...</Container></section>`.
  Reuse `Container` for the centered column instead of repeating `mx-auto max-w-xl px-6`.
  Repeated visual motifs to reuse instead of re-implementing:
  - `Pill` — small rounded badge (blue dot + text), used in the hero.
  - `CtaButton` — the "APPLY NOW / Book your intro call" button + italic
    "No experience needed. Just action." subtext. It appears after the
    results, blueprint, and comparison sections — always via this component,
    never hand-rolled, so copy/style stays in sync.
  - `Card` — bordered, rounded, dark "elevated" panel background.
  - `SectionHeading` — eyebrow + title + optional subtitle, centered.
- **Copy is hardcoded** in the section components (this is a single fixed
  offer page, not a CMS-driven site). FAQ entries live as a `FAQS` array at
  the top of `Faq.tsx`; comparison list items are `WITH_MADDOX` /
  `WITHOUT_MADDOX` arrays in `Comparison.tsx`. Edit those arrays rather than
  the JSX when changing text.
- Everything routes through the `@/*` import alias (`src/*`), configured in
  `tsconfig.json`.

## Design tokens (`src/app/globals.css`)

White/light-blue theme only — no dark-mode media query, no toggle (this
replaced an earlier all-dark palette; if you see dark hex values referenced
anywhere outside this file, they're stale). Custom tokens are exposed as
Tailwind colors via `@theme inline`:

| Token | Hex | Use |
|---|---|---|
| `background` | `#ffffff` | page background |
| `background-elevated` | `#eff6ff` | cards, embed placeholders, pills |
| `foreground` | `#0f172a` | primary text |
| `muted` | `#64748b` | secondary text |
| `accent` | `#2563eb` | brand blue — links, highlighted words, CTA, chart lines |
| `accent-dim` | `#1d4ed8` | CTA hover state |
| `danger` | `#dc2626` | the "X" / most-people-fail-because list |
| `border` | `#bfdbfe` | card/panel borders |

Use these via Tailwind classes (`bg-background-elevated`, `text-accent`,
`border-border`, etc.) instead of introducing new raw hex values. The real
proof screenshots in `public/images/` (white Shopify-admin chrome, black
iMessage/TikTok chrome) intentionally break this palette because they're
photos of a *different* UI — that's expected, don't try to recolor them.
`Comparison.tsx`'s two panels intentionally use ad-hoc Tailwind colors
(`bg-accent`/`bg-white` for the "with Maddox" panel, `bg-red-50`/`border-red-200`
for the "most people your age" panel) rather than the shared tokens, since
they needed a specific light-red danger tint that isn't one of the tokens
above — don't "fix" those back to token classes.

## Content/behavior notes worth knowing before editing

- The three "Apply Now" buttons on `/apply` and the hero's `TypeformEmbed`
  all target the same in-page anchor (`#apply`, set as the `id` on the
  `TypeformEmbed` wrapper div in `Hero.tsx`). If you change how the Typeform
  is embedded, keep that `id="apply"` (or update every `CtaButton` href to
  match). Note this is a same-page fragment on `/apply` — unrelated to the
  `/apply` route name itself, which is just where that page now lives.
- Numbers throughout ($30k/mo, $102,988, 224K sessions, 400K+
  followers, etc.) are specific claims from the real reference page — don't
  round or "clean up" them without being asked, they're presumably accurate
  to the offer. Note: the monthly-income figure in *copy* (Mentor.tsx,
  OfferAuthority.tsx) is $30K/mo (updated from an earlier $20K/mo figure),
  and the follower count in copy is 400K+ (updated from an earlier 290K+
  figure as the account has grown), but the real `tiktok-profile.jpg`
  screenshot itself still shows 290.2K since it's a point-in-time photo —
  its `alt` text intentionally still says 290.2K to accurately describe
  what's actually in that image. Don't
  "fix" that alt text to say 400K; it would misdescribe the screenshot.
  The lifetime-earnings figure in copy is now $300K (owner-confirmed
  2026-10-24; earlier $250K and $200K figures are outdated) — it appears as
  a headline stat in `Hero.tsx` (`/apply`), `OfferHero.tsx` and
  `OfferClose.tsx` (`/offer`), and as a full sentence ("I've made over
  $300,000 selling this exact system myself...") in
  `FreeCoursePartnership.tsx` (`/`) and `FreeCourseConfirmationHowFree.tsx`
  (`/free-course/confirmation`). Audience: 400K+ across all platforms (the
  `SocialProof.tsx` hero line on `/apply`), 280K of that on TikTok.
- The result-card and mentor images are cropped screenshots (status bars /
  app chrome removed, see `public/images/`), not generated graphics — if a
  new proof point comes in, crop it the same way (tight to the content,
  no phone status bar) rather than adding a new CSS/SVG recreation.
- The Wistia (`WistiaEmbed`), Typeform (`TypeformEmbed`), and Whop
  (`WhopCheckoutEmbed`) embeds all make outbound requests to third-party
  domains (`fast.wistia.com`, `form.typeform.com`, `js.whop.com`) — they
  won't render in network-sandboxed dev environments. A clean `npm run
  build` with no console errors is the correct way to verify them there;
  don't conclude they're broken just because a sandboxed screenshot shows
  an empty box.
- Every `wistia-player[media-id="..."]:not(:defined)` blur-placeholder CSS
  rule in `globals.css` is per-media-id (Wistia's own snippet ties the
  poster-swatch URL to that specific id) — adding a new video means adding
  its own rule there, not reusing an existing one.

## Content-audit setup

`/content-audit` won't actually send anything until these exist. See
`.env.example` for the variable names.

1. **OpenAI**: create an API key at platform.openai.com and set
   `OPENAI_API_KEY`. The route defaults to `gpt-4o-mini` — verify that's
   still a current, available model before relying on it long-term (model
   names/availability change over time; override with `OPENAI_MODEL` if
   not).
2. **ConvertKit (Kit)**: create an API key (Account Settings → Developer)
   and set `CONVERTKIT_API_KEY`.
3. In Kit's dashboard, create **custom fields** with exactly these slugs
   (unknown field keys are silently dropped by their API, and renaming a
   slug later breaks any email template merge tags built on the old name):
   `phone_number`, `niche`, `video_ideas`, `product_ideas`.
4. Create a **Form** in Kit for this funnel, set `CONVERTKIT_FORM_ID` to its
   numeric ID, and build an **automation/sequence** triggered by that form
   with the actual game-plan email. That email template is built in Kit's
   own editor, not in this codebase — use Liquid merge tags to pull in the
   generated content. Use the **flat** form, not `subscriber.custom_fields.X`
   — the nested form is what Kit's own docs/support suggest, but in practice
   it does not resolve in Visual Automation emails even when the field has
   real data (confirmed by testing: `{{ subscriber.first_name }}` rendered,
   `{{ subscriber.custom_fields.niche }}` rendered as empty on the same send).
   The flat form works:
   ```
   Your niche: {{ subscriber.niche }}
   Video ideas: {{ subscriber.video_ideas }}
   Product ideas: {{ subscriber.product_ideas }}
   ```
5. **Optional — Zapier**: to also notify the team (e.g. in Discord) on every
   submission, create a Zap with trigger **Webhooks by Zapier → Catch Hook**,
   copy its URL into `ZAPIER_CONTENT_AUDIT_WEBHOOK_URL`, and add an action
   step in Zapier (e.g. **Discord → Send Channel Message**) that formats a
   message from the payload fields (`name`, `email`, `phone`, `answers` —
   an object keyed by question id from `questions.ts`, `niche`,
   `video_ideas`, `product_ideas`). This step is entirely optional and
   best-effort: `sendToZapier` in `route.ts` no-ops if the env var is unset,
   and swallows its own errors, so a broken/missing Zap never blocks the
   visitor's game plan or the ConvertKit delivery.
6. Set all env vars in Vercel's project settings for production, and in a
   local `.env.local` (gitignored) for `npm run dev`.

The ConvertKit API details here (`https://api.kit.com/v4`, `X-Kit-Api-Key`
header, `/subscribers` then `/forms/{id}/subscribers`) came from research
that couldn't load Kit's docs directly (network-blocked) and reconstructed
them from search results instead — internally consistent, but do one live
test end-to-end before treating this as fully verified.

## Free-course lead setup

The free-course landing page's (`/`) lead form (opened by every `FreeCourseCta`
button) POSTs to `/api/free-course-lead`, which forwards each lead straight to a Discord
channel via a Discord "Incoming Webhook" (no Zapier), and also saves it to
the private CRM at `/crm` (see "CRM setup" below).

1. In Discord, open the channel you want leads posted to → **Edit Channel**
   → **Integrations** → **Webhooks** → **New Webhook**. Name it something
   like "Free Course Leads" and click **Copy Webhook URL**.
2. Set that URL as `DISCORD_FREE_COURSE_WEBHOOK_URL` — in Vercel's project
   Environment Variables for production, and in `.env.local` for
   `npm run dev`.
3. That's it — no further Discord-side configuration needed. Each
   submission (name, email, phone) arrives as an embed in that channel.

**Slack (optional).** The same route also posts each lead to Slack when
`SLACK_FREE_COURSE_WEBHOOK_URL` is set (`sendToSlack`), with a link to the
CRM. To get the URL: go to api.slack.com/apps → **Create New App** → **From
scratch** → pick the workspace → **Incoming Webhooks** → turn it on → **Add
New Webhook to Workspace** → choose the channel → copy the URL. Each message
starts with `<!channel>` (@channel) so everyone in the channel gets a phone
push. Visitor-typed text is escaped so it can't add its own pings or fake
links.

If this env var is unset, the API route still returns success and the
visitor still sees the "you're in" confirmation — it just silently skips
the Discord notification, same best-effort pattern as
`ZAPIER_CONTENT_AUDIT_WEBHOOK_URL` above. These leads are also saved to the private CRM
at `/crm` (see "CRM setup" below). There's still no email integration for
them (no ConvertKit, no Zapier). If you want these leads to also land somewhere like
ConvertKit, that would need to be added explicitly.

## CRM setup

`/crm` is a private, password-protected CRM for the sales team. It is not
linked from any public page and is `noindex`.

**What it does**

- **Free course applications** — every submission of the free-course lead
  form lands here automatically. `/api/free-course-lead` writes the lead to
  the CRM directly (`saveToCrm`), alongside the existing Discord
  notification. Both are best-effort: a CRM/database outage never blocks the
  visitor's confirmation page.
- **Leads to dial** — two lists the team fills by hand or CSV import: "Past
  free course" and "High-ticket mentorship applications".
- Every list is a drag-and-drop board with the same six columns, defined once
  in `src/lib/crm/constants.ts` (`STATUSES`): To dial, No answer, Callback,
  Appointment scheduled, Not interested, Closed, Do not call. Add or rename a column there and the
  board, the lead panel and the dashboard all follow. Each status's
  `answered` flag decides whether it counts toward the answer rate.
- A lead is name / phone / email plus **any other fields it arrived with**.
  `normalizeLeadInput` (`src/lib/crm/leads.ts`) picks the three core fields
  out by common header names and keeps everything else in the lead's `extra`
  JSON, which the lead panel shows and lets you edit. Imports skip leads
  whose phone (or, with no phone, email) is already in that list.
- **Dashboard** — a time-frame switcher at the top (1 day, 7 days, 30 days,
  3 months, 6 months, 1 year, Lifetime; `STAT_RANGES`) drives two separate
  sections, computed in `getStats(access, range)`:
  - *Free course opt-ins* — a cohort: opt-ins that came in during the range
    and what has happened to them since (dialed, answer rate, closed;
    conversion = closed ÷ opt-ins).
  - *Leads to dial* — activity on the two dial lists during the range:
    dialed = leads called or moved columns in the range (from `crm_events`),
    answered = of those, now in an `answered` column, closed = moved to Closed
    in the range; conversion = closed ÷ dialed. Plus a per-list table, total
    leads in the lists and how many haven't been called yet. "Lifetime" also
    counts leads worked before event logging.
  Each section only shows for people with access to it.
- **Graphs and custom dates** (owner's request Nov 10 2026). Every stats
  page's time-frame switcher has a **Custom** option (two date pickers;
  `range=custom&from&to` on `/api/crm/stats`, whole local days, `upTo()` in
  `getStats` adds the end date). Stat cards marked 📈 open a graph
  (`TrendDialog` → `TrendPanel` → `TrendChart`, plain SVG, hover/tap for each
  bucket). Analytics has a 📈 Graphs panel and the Leaderboard an "Over time"
  panel (one line per person). Data: `GET /api/crm/trends`
  (`src/lib/crm/trends.ts`; metrics listed in `trendMetrics.ts`), bucketed by
  hour/day/week/month in the viewer's time zone, with the same access rules
  as the dashboard (cash, visitors and opt-in rate are owner-only).
- **Live opt-ins** — while the CRM is open it asks `/api/crm/leads/new`
  every 10 seconds (`POLL_MS` in `CrmApp.tsx`) for free-course opt-ins newer
  than its cursor. New ones are added to the board without a refresh, show a
  notice in the corner, bump a "new" badge on the tab, and play a chime
  (`chime.ts`, generated with Web Audio; the header's Sound on/off button
  mutes it per computer). Browsers only allow the sound after the first
  click or key press on the page. The dial lists load in the order leads
  were added (`seq`); applications load newest first.
- **Who did what** — every status change, appointment, import and call is
  stored with the person who made it (`crm_events.actor_id` / `actor_name`;
  "owner", a `crm_users` id, or "website"/"webhook"). The lead panel's history
  shows the name, and the dashboard has a **Team leaderboard** (dials, leads
  called, answered, answer rate, closes per person for the chosen time frame).
  Calls are credited through the dialer's Twilio identity
  (`dialerIdentity(access, actorId)` → `crm_a_d_u<id>`), since the voice
  webhook has no login cookie.
- **Repeat opt-ins** — when someone already in Free course applications
  opts in again (same phone, or same email if no phone), `addLeads` calls
  `reOptIn` instead of skipping them: `opt_in_count` goes up,
  `last_opt_in_at` is set, and the lead moves back to To dial with its
  appointment and first-contact time cleared (so the speed timer restarts).
  Leads in Closed or Do not call stay put but still get the count, a
  `reoptin` history event and a restarted speed-to-lead timer (every opt-in
  clears `first_contact_at`, owner Nov 16 2026). Cards show "Opted in 2×", the live notice says
  "Opted in again", and the applications list / live poll / opt-in stats use
  `coalesce(last_opt_in_at, created_at)`. Dial-list imports still skip
  duplicates.
- **Speed to lead** — `crm_leads.first_contact_at` is set the first time a
  lead is called from the CRM or moved out of To dial (backfilled from
  `crm_events` on startup). Free-course application cards show a live "⏱ 2m
  10s waiting" timer (green, red after 5 minutes, `SPEED_TO_LEAD_SECONDS` —
  the confirmation page promises a call within 5 minutes), then "Called in
  …". The opt-ins section of the dashboard adds average and median time to
  first call, % called within 5 minutes and how many are still waiting.
- **Recording link** — leads in Closed have an optional "Call recording
  link" field in the lead panel (`crm_leads.recording_url`, http/https only),
  for a Loom/Drive/Fathom link to the closing call. The card shows a
  "▶ Call recording" link when one is set.
- **Call notes** — each call in the lead panel's history has its own notes
  box (`PATCH /api/crm/leads/[id]/calls/[eventId]`). Calls are not recorded.
- **Call button** — places the call from the browser through Twilio, showing
  the Twilio number as caller ID. Leads marked Do not call can't be dialed
  (blocked in the UI and again in `/api/crm/twilio/voice`).

- **Commissions, bounties and bonuses** (`src/lib/crm/pay.ts`, owner's
  request Nov 9 2026). Never stored per close: `buildLedger()` works every
  commission line out from the leads currently in Closed, so moving a close
  back out of Closed drops its commission, bounty spot and bonus by itself.
  Only team members' closes count (`closed_by_id`); the owner's own closes
  never earn commission or fill a bounty.
  - *Plans* (`CLOSE_PLANS`, owner Nov 12 2026): Base44 plans. Stored ids
    stay as they were: `monthly` = **Builder Monthly** ($250 to Maddox since Nov 28 2026, $225 before; past closes keep their saved amount),
    `yearly` = **Starter Yearly** ($250), `builder_yearly` = **Builder
    Yearly** ($475, team commission $100 by default via the
    `crm_commission_rates.builder_yearly` column). The close dialog asks
    which of the three was sold; bounties/bonus rules can target any one.
  - *Rates* — set per person on the **Team** tab ($ per close for each plan),
    kept as history in `crm_commission_rates`: a new rate counts from
    now on; the first rate set (or "Also apply to their past closes") gets
    `effective_from NULL` and covers every earlier close.
  - *Bounties* (`crm_bounties`) — the owner posts them from the bounty board
    on the **Dashboard** and **Leaderboard**; everyone sees them (progress,
    who took each spot). The first `target` matching closes after the bounty
    starts (before its deadline / early end) take the spots in order, oldest
    bounty first, one bounty per close. `mode` replace = pays the bounty
    amount instead of the normal rate; extra = on top. Owner-only actions are
    enforced in `POST /api/crm/bounties`.
  - *Bonus rules* (`crm_bonus_rules`) — every N matching closes a member
    makes while the rule is on pays +$X. Rules count from the day they're
    turned on; to change an amount, turn the old one off and add a new one.
  - *Manual lines* (`crm_pay_entries`) — adjustments (+/−) and payouts.
  - **💰 Team stats** tab (owner only, `TeamPay.tsx`, `GET /api/crm/pay`,
    `GET /api/crm/activity`): any time frame (Today, 1/7/30 days, 3 months,
    1 year, Lifetime, custom dates) → per-person dials, booked, closes,
    commission by type, paid out, owed (all time); click a person for every
    commission line and their full activity feed from `crm_events`.

- **Past leads order** (owner, Nov 30 2026; `pastLeadOrder.ts`): To dial shows
  applicants who said they're 18+ or have a job first, then the rest by `seq`.
- **Voicemail never counts as an answer** (owner, Nov 29 2026;
  `answered.ts`): `PERSON_ANSWERED` per call (length + next column; any
  call of 3+ min counts as a person whatever the column, owner Dec 10 2026),
  `leadAnswered` per lead, used by answer rates, KPIs, talk time and graphs.
- **Partner analytics** (owner only, Nov 29 2026; `partnerAnalytics.ts`,
  `PartnerAnalytics.tsx`, `/api/crm/partners/[id]/analytics`): click a partner
  on the Affiliates tab. Analytics cash collected AND profit include only what
  the owner keeps after the partner's commission. Never in `/partner`.
- **Profit after closers** (owner's Analytics tab, Nov 29 2026): cash
  collected minus what closers *earned* in the time frame (`closerCosts()` in
  `pay.ts`, same ledger as Team stats; payouts never count again). Before ad
  spend. Warns when a closer with closes has no rate.

- **💵 My pay** (team members only, owner's request Nov 16 2026): a top-bar
  tab (`MyPay.tsx`, `GET /api/crm/pay/me` → `myPay()` in `pay.ts`) showing
  what they're owed (earned − paid, all time), earned this month, total
  earned/paid, last payout, their current rates, and their own ledger lines
  (commissions, bounties, bonuses, adjustments, payouts) from the same
  `buildLedger()` the owner's Team stats use. Only their own lines.

**Code map**

- `src/app/crm/` — the page, login page and `login`/`logout` server actions.
- `src/components/crm/` — the client UI (`CrmApp` is the shell).
- `src/lib/crm/` — server code: `db.ts` (Postgres), `leads.ts` (queries +
  stats), `auth.ts` (owner password + signed cookie), `users.ts` (team accounts), `twilio.ts` (access token +
  webhook signature check).
- `src/app/api/crm/` — JSON routes. Everything except `webhook` and
  `twilio/voice` requires the login cookie (`crmRoute`). `webhook` requires
  `CRM_WEBHOOK_SECRET`; `twilio/voice` requires a valid Twilio signature.

**Database.** Postgres via `@neondatabase/serverless`. Tables (`crm_leads`,
`crm_events`) are created automatically on first use — there's no migration
step. Locally, with no `DATABASE_URL`, `db.ts` falls back to PGlite (an
embedded Postgres, a devDependency) stored in the gitignored `./.crm-dev-db`,
so `npm run dev` works with no account. That fallback is disabled in
production.

**Production setup (Vercel)**

1. Vercel project → **Storage** → **Create Database** → **Neon** → connect it
   to this project. Vercel adds `DATABASE_URL` for you.
2. Project → **Settings** → **Environment Variables**: add `CRM_PASSWORD` (the
   owner's password) and `CRM_SESSION_SECRET` (a long random string).
3. Redeploy. Sign in at `/crm/login` → "Owner sign in".

**Who can sign in**

- **The owner** signs in at `/crm/login?owner=1` ("Owner sign in") with
  `CRM_PASSWORD`. There is exactly one owner login and it has no account row.
  Only the owner sees the **Team** tab. Don't share `CRM_PASSWORD` with the
  team; if it was shared before accounts existed, change it in Vercel.
- **Everyone else** creates their own account at `/crm/signup` (name, email,
  password). New accounts are `pending` and cannot sign in until the owner
  clicks **Approve** on the Team tab. The owner can **Remove access**
  (`disabled`, reversible) or **Delete** an account there.
- Accounts live in `crm_users` (`src/lib/crm/users.ts`); passwords are stored
  as salted scrypt hashes. `getSession` (`auth.ts`) re-checks the account's
  status in the database on every request, so removed access stops working on
  the member's next click (the CRM's 10-second poll signs them out even if
  they do nothing). Team routes (`/api/crm/team`) are owner-only.
- **What each person can see.** On the Team tab the owner ticks "Free course
  opt-ins" and/or "Leads to dial" per account (`can_applications` /
  `can_dial`, both on by default). It is enforced on the server, not just
  hidden: `canAccess` (`constants.ts`) gates the lead routes, the live
  opt-in poll, the dashboard numbers (`getStats(access)`) and, through the
  dialer's Twilio identity, the Call button. A lead in a list someone can't
  see returns 404 for them. Changes apply on their next request.
- There is no "forgot password" flow. To reset one, delete the account and
  have the person sign up again.

**Twilio setup (the Call button)**

1. Twilio Console home → **Account Info**: copy the Account SID
   (`TWILIO_ACCOUNT_SID`) and Auth Token (`TWILIO_AUTH_TOKEN`).
2. **Account → API keys & tokens → Create API key** (type: Standard). Copy
   the SID (`TWILIO_API_KEY_SID`, starts `SK`) and the Secret
   (`TWILIO_API_KEY_SECRET`) — the secret is shown only once.
3. **Voice → Manage → TwiML Apps → Create new TwiML App**. Set its Voice
   **Request URL** to `https://www.brandacquisition.co/api/crm/twilio/voice`,
   method **POST**. Use the exact host the site serves from (currently the
   `www` one): Twilio signs the URL it calls, and a redirect breaks the
   signature check. Copy the app's SID (`TWILIO_TWIML_APP_SID`, starts `AP`).
4. `TWILIO_PHONE_NUMBER` = the Twilio number to show as caller ID, in E.164
   form (`+15551234567`).
5. Add all six as Vercel environment variables and redeploy. Until they're
   all set, clicking Call lists the ones still missing.

Notes: a Twilio **trial** account can only call numbers you've verified and
plays a trial message first — upgrade it before real dialing. The first call
from each browser asks for microphone permission. The browser never chooses
the number to dial: it sends a lead id, and the voice route looks the number
up in the CRM database.

**⭐ Customers board** (owner, Nov 24 2026; `src/lib/crm/customers.ts`,
`Customers.tsx`, `GET/POST /api/crm/customers`). Upsells after the Base44
sale. `closeLead` puts every closed lead in `crm_leads.cust_status = 'base44'`
("Closed · Base44") with `cust_next_at` = 7 days out, and makes the closer
the claimer (they own the customer). `moveDueCheckins` (from `listLeads` /
`listCustomers`, at most once a minute, SKIP LOCKED) moves due customers to
`checkin` and posts one Slack + Discord message (`CUSTOMER_SLACK_WEBHOOK_URL`
/ `CUSTOMER_DISCORD_WEBHOOK_URL`, else the free-course opt-in webhooks).
Columns (`CUSTOMER_STATUSES`): Closed · Base44, Check-in, No answer,
Mid-ticket call booked, High-ticket call booked, Mid-ticket closed,
High-ticket closed, Not interested (→ back to Check-in 14 days later). Moves
log `customer` events. Moving a lead out of Closed drops it from the board
only while it's still in Closed · Base44. Backfill migration
`2026-11-24-customers-board`: closes from the last 7 days → Closed · Base44,
older → Check-in quietly (no ping). Visible to anyone with opt-in or dial
access. Check-in script: https://claude.ai/artifact/X7PJBaRxTUBexdVLfCQfyr
**Check-in notes** (`crm_leads.cust_notes` jsonb, `CHECKIN_NOTE_FIELDS`,
`CheckinNotes.tsx`): a box on a customer's lead card with the script's
answers (progress, why stuck, goal, hours, income, investing, 1-on-1 vs
group, fit, Meet time, other), saved per field on blur via POST
`/api/crm/customers { id, notes }` (merges keys, empty removes). Cards show
"📝 Check-in notes · <fit>".

**KPIs and strikes** (owner, Nov 24 2026; `src/lib/crm/kpis.ts`, tab "🎯
KPIs", `/api/crm/kpis`). Applies to active team members with dial access
(not the owner), from Nov 25 2026 on, and not on the day they join:
50 different people dialed every day incl. weekends (ET; same person/phone twice = 1) and ≥30% yearly plans
(Starter Yearly or Builder Yearly) over the last 10 closes, checked per
finished week with a close in it. Each miss = 1 strike (`crm_strikes`,
unique per user/kind/period so never given twice; removed strikes stay
removed). Strikes expire 30 days after given; 3 active = "fired" flag (the
owner deactivates the account himself). Owner can remove (excuse), restore,
or add strikes. Members see only their own card. `giveDueStrikes` runs from
the board refresh (at most every 10 min) and the KPI page.
Any call counts as a dial however long it rang (owner Dec 16 2026; before
that it had to be answered or ring 10-15+ s), except spam dialing: calls in a
60 s window with 5+ different people (`SPAM_DIALED`, same rule as
`findBursts`). From Nov 30 2026 (`countRulesFrom`) a past lead counts only if no opt-in
5 min to 7 days old was waiting uncalled when it was dialed (`optInsWaiting` on
the event). Earlier days keep the old count. Talk time: 30 min/day (owner Dec 17; was 20 from Dec 15)
on calls passing `TALKED` (`answered.ts`, owner Nov 30: no voicemail or AI screener;
Dec 16: only calls over a minute, 61+ s), shown but gives no strikes. Owner-only flag for
5+ different people dialed within 60 s (`findBursts`, last 7 days).
**Customers board extras** (owner, Dec 16 2026): moving a customer into
Mid-/High-ticket call booked requires the strategy call time
(`cust_call_at`/`cust_call_tz`, AppointmentDialog with `strategy`, no
"save without a time"); Mid-/High-ticket closed requires total price and cash
collected (`cust_close_price`, `cust_cash_collected`; cash collected is what's
tracked) plus an optional payment-split note (`cust_payment_split`,
`CustomerSaleDialog`). Enforced in `setCustomerStatus`. **On calls now**
(Dashboard, everyone): `LiveCallsNow` polls `/api/crm/live-calls` every 5 s.

**Dec 16 2026 additions (owner):**
- *Mid/high-ticket commission*: `crm_ticket_commission` (% of cash collected
  per member, Team tab "Mid/high-ticket commission"; Mahamed 20/20 via
  migration `2026-12-16-mahamed-ticket-commission`). The closer is whoever
  moved the customer into Mid/High-ticket closed (`cust_closed_by_*`,
  `cust_closed_at`); lines come from `loadTicketCloses` in `buildLedger`, so
  they show in Team stats, My pay and closer pay. Analytics: mid/high-ticket
  cash is part of Total cash collected and profit (`Revenue.ticket`), with
  its own cards.
- *Strategy call reminders*: `sendCallReminders` (customers.ts) 15 min before
  `cust_call_at`: Slack/Discord ping (customer channels) + a Twilio text to
  the customer (`TWILIO_PHONE_NUMBER`; needs an SMS-capable, A2P-registered
  number, else it just logs). Runs from listLeads / listCustomers /
  live-calls polls (CRM must be open somewhere), once per call
  (`cust_call_reminded_at`, reset when the time changes).
- *Customers tab access*: `crm_users.can_customers` (default true), Team tab
  checkbox; `Access.customers` gates the tab and `/api/crm/customers`.
- *AI call review* (`callReview.ts`): recordings ≥ 60 s are transcribed
  (OpenAI `gpt-4o-mini-transcribe`, fallback `whisper-1`) and graded
  (`CALL_REVIEW_MODEL`, default gpt-4o-mini) after the recording webhook
  (`after()`); any recorded call has an "🤖 AI review" button (POST
  `/api/crm/leads/[id]/calls/[eventId]/review`). Saved on the call event as
  `data.review` (JSON string) + `data.transcript`. Check-in calls fill only
  empty check-in notes, marked "(AI, from the call)".
- *Auto-dial* (Leads to dial only, `autoDialSetting` in CrmApp, per
  computer): after a call is wrapped up (outcome picked / panel closed), an
  8 s countdown calls the next To dial lead (not blocked, has phone, not
  someone else's, not already called/skipped this session). One call at a
  time, so it never trips the spam-dial rule.
- *💬 Text* (`TextLead.tsx`): a box beside the button always shows the message to send (click to edit; presets under it swap it in); `sms:` link opens the closer's Messages
  with the lead's number and a casual ready message ("yo {name}, saw you
  just opted in…"); "Edit text" picks/edits templates, "Save as my default"
  stores per computer (localStorage `crm.textTemplates`).
- *Daily recap* (`recap.ts`, GET `/api/crm/recap`, header `x-recap-key` =
  `DAILY_RECAP_KEY`): counts only (no opt-in names, and no Base44 cash, total
  cash or other revenue $: closes are counts, owner Dec 16 2026). Only
  exception: cash collected on mid-/high-ticket closes (never the price). Zapier's "Daily sales
  recap → #daily-metrics" workflow fetches it at 11:45 PM ET and posts it.
  It used to parse Discord posts and said 0 after the opt-in embeds were
  renamed.

Clicking a name opens their KPI analytics (`kpiProfile.ts`, `KpiProfile.tsx`,
`/api/crm/kpis/[id]`): lead lists, call lengths, stages, outcomes, hours, days,
every call with its recording. Owner: anyone; members: only themselves.

**Opt-in limit per IP** (owner, Nov 24 2026). `/api/free-course-lead` accepts
at most 3 opt-ins per IP per hour (`allowOptInFromIp`, table
`crm_optin_ips`; IP from Vercel's x-forwarded-for). A 4th returns 429 and
is not saved, posted to Slack/Discord, or reported to Meta/TikTok; the form
says "Too many sign-ups from this connection". No per-phone limit (owner's
call). If the check errors, the opt-in goes through.

**No-answer claims expire** (owner's request Nov 23 2026). A claimed lead in
No answer 1/2/3 is unclaimed after 8 hours (`releaseStaleNoAnswerClaims` in
`leads.ts`, run from `listLeads` at most once a minute). The clock is the
latest of: moving into its column, its last call, its claim. Logged as a
"claim" event with `reason: no_answer_8h`, actor "CRM".

**Calls back to the Twilio number** (`/api/crm/twilio/incoming`, owner's
request Nov 9 2026). Every open CRM tab registers its Twilio device for
incoming calls (token grant `incoming.allow`). When someone calls the number:
1. it rings whoever last called that lead (else whoever claimed it), 20 s;
2. then everyone who can see the lead's list and has the CRM open (owner
   first; Twilio rings max 10 at once), 20 s;
3. then voicemail (up to 2 min). Unknown numbers skip step 1.
The tab shows a green "Incoming call" bar (Answer / Not me); answering opens
the lead and logs "Answered their call back" (`/api/crm/twilio/answered`).
Missed calls set `crm_leads.missed_call_at` (red "📞 Missed call" badge, lead
floats to the top of its column, box in the lead panel with the voicemail
player via `/api/crm/leads/[id]/voicemail`, which fetches the recording from
Twilio with the account credentials). Calling the lead clears it. Each call is
a row in `crm_inbound_calls`, so Twilio retries never alert twice.

**Who's on a call (owner, Nov 22 2026):** `crm_leads.live_call_*` holds the
call happening with a lead right now. `recordCall` sets it to `dialing` (who
dialed); the `<Number>` status callback (`/api/crm/twilio/call-status`, keyed
by ParentCallSid) flips it to `live` when they pick up and clears it when the
call ends; answering a call back sets it `live` and the incoming route clears
it. Stale rows expire (3 min dialing, 3 h live). `LiveCallBadge` shows
"🔴 On a call with NAME · m:ss" on the card and in the lead panel; cards can't
be dragged and PATCH refuses status moves (409) while someone else is on the
call. Lists refresh every 10 s.

**Blocked numbers (owner, Nov 22 2026):** "🚫 Block this number" in the lead
panel (PATCH `{ blocked }` → `setBlocked`) sets `crm_leads.blocked_at` /
`blocked_by_name` on every lead with that `phone_e164`. Incoming calls from a
blocked number get `<Reject reason="busy"/>` (no ring, alert or voicemail);
the voice route, dialer and Call buttons refuse to dial them. Card shows
"🚫 Blocked"; Unblock in the same spot.

**Call recordings (owner, Nov 23 2026):** the voice route's `<Dial>` has
`record="record-from-answer-dual"`; Twilio's recording callback
(`/api/crm/twilio/recording`, CallSid = the dialer's call) saves
`recordingSid` / `recordingSeconds` on that "call" event. `CallEntry` shows a
player that streams `/api/crm/leads/[id]/calls/[eventId]/recording` (proxied
from Twilio with account credentials). No automated "this call may be
recorded" message (owner's call); callers say it themselves.
Alerts (`src/lib/crm/notify.ts`): "📞 We have a missed call from "Name"
(phone)" and, if they leave one, a voicemail alert, posted to
`SLACK_MISSED_CALL_WEBHOOK_URL` (Slack incoming webhook) and
`DISCORD_MISSED_CALL_WEBHOOK_URL` (Discord channel webhook); each is skipped
while unset.
Setup: Twilio Console → Phone Numbers → Active numbers → the number →
Voice configuration → "A call comes in": Webhook,
`https://www.brandacquisition.co/api/crm/twilio/incoming`, HTTP POST.

**Inbound webhook (optional).** `POST /api/crm/webhook?list=<list id>` with
header `x-crm-secret: <CRM_WEBHOOK_SECRET>` and a JSON lead (or
`{ "leads": [...] }`) adds leads from outside tools. List ids:
`free_course_application` (default), `dial_free_course`, `dial_high_ticket`.

## Affiliates (UGC creators)

Owner's request Nov 15 2026. Creators send people to the organic free-course
page with their own link and see how many opt-ins and closes it produced.

- **Accounts**: `/affiliates/signup` → pending → the owner approves on the
  CRM's **🤝 Affiliates** tab (owner only, `Affiliates.tsx`,
  `/api/crm/affiliates[/id]`), setting $ per close for each plan. Approval
  gives them a code from their name; their link is `/?ref=CODE`. Separate
  table (`crm_affiliates`) and cookie (`aff_session`, `affiliateAuth.ts`)
  from the team, so an affiliate login can never open the CRM.
- **Tracking**: `captureAttribution()` stores `?ref=` for 30 days (latest
  link wins) and beacons `/api/affiliate-visit` (site_events funnel
  `affiliate`, campaign = code). The organic opt-in sends the code;
  `/api/free-course-lead` tags only leads that opt-in just created
  (`attributeLeads`, `crm_leads.affiliate_id` / `affiliate_name`). Re-opt-ins
  of people already in the CRM and the ad funnel are never credited.
- **Money**: closes of their leads (status Closed, any closer) earn the rate
  in `crm_affiliate_rates` that applied at `closed_at` (history like the
  team's; NULL effective_from = covers all earlier closes). Payouts the
  owner records go in `crm_affiliate_payouts`; owed = earned − paid. Team
  commissions are unaffected.
- **`/affiliates`** dashboard: link + copy, earned/paid/owed, visitors,
  opt-ins, closes, close rate, closes and earnings by plan, latest sales
  (plan, date, commission). Never lead names or contact details.
- Leads show a purple "🤝 Name" badge in the CRM.

## Mad Media partners (Base44 sub-affiliates)

Owner's request Nov 16 2026. People with their own audience sell Base44 with
the owner's AffiliateConsulting links plus their own subid
(`https://re.aistorebuilder.com/base44?subid=THEIRS`, `LINK_BASES` in
`partners.ts`). Branded **Mad Media** only: nothing in `/partner` mentions
Maddox, Brand Acquisition or this site.

- **Events**: AffiliateConsulting (Settings → Webhooks → JSON webhook) posts
  sign-ups, purchases and reversals for the owner's whole account to
  `/api/partner-webhook` (signed; the `?key=<PARTNER_WEBHOOK_KEY>` URL key is only needed while `PARTNER_WEBHOOK_SECRET` isn't set) (1.5–3 h after they
  happen). Field names aren't documented, so `readEvent` finds them by name
  anywhere in the body (any `subid`/`sub_id`/`subId1`… key, plan/billing,
  commission, country, order id) and every raw body is kept in
  `crm_partner_events.raw`. Events whose subid belongs to a partner get their
  `partner_id` and a `commission` fixed at arrival (owner-set rate per plan;
  a reversal takes back the matching order's commission). Everything else is
  stored as the owner's. With `PARTNER_WEBHOOK_SECRET` (the endpoint's `whsec_…` signing secret) set, every request must carry a valid `X-AC-Signature: t=…,v1=…` (HMAC-SHA256 of `t + "." + raw body`, t ≤ 5 min old). `X-AC-Event` gives the event type and `X-AC-Delivery` de-duplicates retries (`ext_id`). Once a
  real event arrives, check the CRM's "Show newest raw event" and adjust
  `readEvent` if a field wasn't picked up.
- **Accounts**: `/partner/signup` → pending → owner approves in the CRM's
  🤝 Affiliates tab ("Mad Media partners" section, `Partners.tsx`,
  `/api/crm/partners[/id]`) with a sub-ID and $ per plan (Builder/Starter ×
  Monthly/Yearly). Own table `crm_partners` and cookie `mm_partner`
  (`partnerAuth.ts`). Payouts: `crm_partner_payouts`; owed = earned − paid.
- **Dashboard** (`/partner`, `/partner/links`, `/partner/payments`): laid
  out like the AffiliateConsulting dashboard: earnings with 1D/1W/MTD/1Y/All
  and a chart, signups, purchases, conversion, reversals, monthly/yearly $,
  yearly plan ratio, plans/countries tables, links with copy buttons, payout
  history. Eastern time. Only their own events.
- **Partner links (AffiliateConsulting's "Tracking Sales by Setter", Nov 16
  2026)**: the owner's link + `&sharedid=<partner>`, e.g.
  `https://re.aistorebuilder.com/base44?subid=mad-media&sharedid=henry`
  (`partnerLinksFor`, `OWNER_SUBID` = `PARTNER_OWNER_SUBID` or `mad-media`).
  `subid` stays the owner's (it credits the account); AffiliateConsulting
  sends the shared ID back as the webhook's `data.shared_id`, which
  `ingestEvent` matches against the partner's **Shared ID**
  (`crm_partners.subid`; the owner's own sub-ID can't be used as one).
  Old **manual mode** still works: a partner with "Manual link sub-ID"
  (`link_subid`) gets plain `?subid=<that>` links and the owner assigns their
  sales with **Assign to** in "Latest webhook events" (`assignEvent`,
  `PATCH /api/crm/partners/events/[id]`, `assigned_manually`; manual
  assignments survive ID changes). The real event body: `data.subid`,
  `data.shared_id`, `data.commission`, `data.billing_period`,
  `data.action_id`, `data.country`, `data.event_date`, `type`
  (`purchase.created` etc.), no plan name (plan comes from billing period +
  commission).
- **Payout details** (Nov 16 2026): the partner's Payments tab asks for
  name on the account, bank name, checking/savings, routing number (9 digits,
  ABA checksum) and account number (typed twice). Stored in
  `crm_partner_payout_details` with the numbers AES-256-GCM encrypted
  (`PARTNER_PAYOUT_KEY`, `lib/crm/payoutDetails.ts`; no key = nothing saved).
  The partner only ever sees the last 4 digits; the owner's partner card has
  "Show full numbers" (`GET /api/crm/partners/[id]/payout-details`).
- **Payout info popup** (owner, Dec 15 2026; `PayoutInfoPopup.tsx`,
  `lib/crm/payoutExtra.ts`, table `crm_partner_payout_extra`): partners with
  bank details but no mailing address get a popup on every portal page
  (rendered by `Shell`): "We need more information from you for your payout"
  → street, apt, city, state, ZIP, optional wire routing number. Then "! Get
  payments with Zelle" → Continue (Zelle name + phone) or No. Shows until
  both are answered. The owner sees address, wire routing and Zelle under
  "Show full numbers" on the partner card.
- **Payout periods** (`lib/crm/partnerBatches.ts`): sales grouped into 5-day
  Eastern-time periods from Nov 1 2026; 14 days after a period ends it is
  "Ready to approve" on the owner's card → Approve (amount frozen in
  `crm_partner_payout_batches`, partner sees "Pending") → Mark paid (partner
  sees "Paid out"); Undo for both. A reversal comes out of the original sale's
  period if it isn't approved yet, else out of the period it happens in;
  late events in approved periods and periods ≤ $0 carry into the next one.
  `PARTNER_PAYOUT_PERIOD_DAYS` / `PARTNER_PAYOUT_HOLD_DAYS` change 5 / 14.
  Totals: paid = paid periods + one-off payouts (`crm_partner_payouts`).
- **Marketing assets** (`/partner/assets`, `crm_partner_assets`): the
  partner's own links (VSL, webinar, ad, doc...), search + sort.
  **Knowledgebase** (`/partner/knowledgebase`): how they earn (their rates),
  getting credit (clean sign-up flow), which link, payouts, FAQ.
  **Settings** (`/partner/settings`): name, password change, payout method.
- **Own domain**: `PARTNER_HOSTS` (comma-separated hosts, e.g.
  `partners.madmedia.co`). On those hosts `src/proxy.ts` serves only
  `/partner*` and the webhook and sends every other path to `/partner`. Add
  the domain to the Vercel project too. Ad pixels never load on `/partner`.
  **Partners never use brandacquisition.co** (owner, Nov 25 2026): on any
  other host `/partner*` 308s to the same path on the first `PARTNER_HOSTS`
  host (www.madmediaaffiliate.com). Owner demo link:
  www.madmediaaffiliate.com/partner/demo — it bounces to brandacquisition.co
  /partner/demo to check his CRM sign-in, which hands back a 60 s signed pass
  (`?t=`) that becomes a signed 12 h `mm_demo` cookie on the partner domain. Always give partners
  www.madmediaaffiliate.com/partner/signup and /partner/login.

## CRM navigation and 📊 Content (owner's request, Nov 16 2026)

- **Header**: the top bar keeps Dashboard, 🏆 Leaderboard, Organic opt-ins,
  Ad opt-ins, Leads to dial. Owner-only pages (Analytics, 📊 Content,
  💰 Team stats, Team, 🤝 Affiliates) are in the **☰ menu** at the top left
  (`OWNER_MENU` in `CrmApp.tsx`); the open one shows as a highlighted pill in
  the top bar, and the ☰ gets a red dot when Team / Affiliates have pending
  requests. Team members never see the ☰.
- **📊 Content** (`Content.tsx`, `lib/crm/content.ts`): every post published
  through bundle.social with views, likes, comments, shares, saves and
  engagement per platform (Instagram + TikTok; Snapchat has no stats there),
  plus followers per account. One filter bar (7/30/90 days, all time; account;
  platform; trial vs normal reels) drives four views: Overview (KPIs, views
  gained per day, top posts, best formats), Posts (sortable table, ↗ opens the
  post), Formats (avg / median views per format, best post), Accounts
  (followers, change, sparkline). Formats come from post titles
  (`classifyTitle`: `main_list_0` → List, `Break Free v137`, `Trial reel:
  d05.mp4` → Daily story reel, Broke to Rich…); name new formats there.
- **Data**: `syncContent()` reads bundle.social (`BUNDLE_API_KEY`): `/team/`,
  `/post/?status=POSTED`, `/analytics/post`, `/analytics/social-account`
  (daily snapshots), into `crm_content_posts` / `crm_content_daily` /
  `crm_content_accounts`. Posts from the last 30 days refresh every 6 h,
  older ones every 3 days. Runs from "Refresh now" (`POST
  /api/crm/content/sync`, ~45 s per call, the UI repeats while posts remain),
  automatically on the first visit, and from a daily Vercel cron
  (`vercel.json` → `/api/cron/content-sync`; with `CRON_SECRET` set only
  Vercel's Bearer call runs it, otherwise at most hourly).

## Ad funnel and ad tracking

Built for running Meta ads to the free course (owner's request, Oct 2026).

- **`/free-training`** — the cold-traffic funnel, modeled on a reference quiz
  funnel (ai-advertiser.com/free-course-c): hook page (Porsche photo,
  `public/images/maddox-porsche.jpg`) → 8-question quiz → "analyzing" screen
  → a personalized plan (level from their experience, milestone from their
  90-day goal, default "your first $10K month", with a 10-minute "spot held"
  countdown) → **`/free-training/watch`**: a vertical VSL with the opt-in
  button locked until they've *watched* (not skipped to) the point 30 seconds
  before the end. Quiz copy and plan logic: `src/components/ad-funnel/quiz.ts`.
  The video id is `AD_VSL_MEDIA_ID` in `VslGate.tsx`; while it's empty the
  page shows a placeholder and the button is unlocked, so the funnel works
  before the VSL exists. Small print (income + Base44 disclosure) is
  `Disclaimer.tsx`. Both pages are `noindex`.
- **Quick-VSL test (owner, Nov 25 2026, 24 h from ~9 PM ET).** While
  `QUICK_VSL_TEST` (AdFunnel.tsx) is true, the quiz skips the plan screen and
  goes straight to **`/free-training/video`** (`QuickVsl.tsx`): the organic
  home-page VSL (`mmgcz1a9lr`) with the opt-in button open (no watch-to-unlock).
  Opt-ins still land in Ad opt-ins with quiz answers + the same ad reporting,
  plus extra info "Funnel version: Quiz → organic VSL (test Nov 25)". Set it
  to false to go back to plan → `/free-training/watch`.
- **CRM split.** Opt-ins from `/free-training` go to the **Ad opt-ins** list
  (`ad_free_course_application`); the main page's go to **Organic opt-ins**
  (`free_course_application`). `FreeCourseCta` takes `funnel="ads"|"organic"`.
  Both lists behave the same (live poll + chime, re-opt-ins, speed to lead;
  `OPT_IN_SOURCES` / `isOptInSource` in `constants.ts`), and both are covered
  by the one "Free course opt-ins" access switch. Ad leads carry their quiz
  answers as extra info, and every opt-in stores `crm_leads.attribution`
  (utm_*, fbclid, Meta's fbc/fbp, landing page, IP, user agent). The lead
  panel's "Came from" shows only the utm/landing fields; IP, user agent and
  browser ids never leave the server.
- **Dashboard.** Organic vs ads side by side (visitors, opt-ins, opt-in rate,
  answer rate, booked, closed, speed to lead), the ad funnel's drop-off per
  step, and ad opt-ins by `utm_campaign` / `utm_content`. Visitors come from
  first-party tracking: `src/lib/tracking.ts` `trackStep()` →
  `POST /api/track` → `site_events` (anonymous visitor id, funnel, step; one
  row per visitor per step per hour). Steps are listed in `FUNNEL_STEPS`.
  Exception (Nov 12 2026): the ad funnel's first step ("Landed on the quiz
  page", `ads`/`view`) is recorded on the server by
  `src/app/free-training/page.tsx` when the page is requested (visitor id =
  anonymous hash of IP + user agent; bots and prefetches skipped), because
  the browser beacon missed most TikTok in-app-browser visitors. Later steps
  still come from the browser, so they can undercount.
  Opt-in rate = tracked opt-ins ÷ tracked visitors, so leads from before
  tracking existed don't skew it.
- **Meta Pixel** (`src/components/tracking/MetaPixel.tsx`, in the root
  layout): loads only when `NEXT_PUBLIC_META_PIXEL_ID` is set, never on
  `/crm`. PageView on every page, ViewContent on the VSL page, custom
  QuizComplete / VslUnlocked, and Lead on opt-in. It also remembers utm/fbclid
  from the ad click for the opt-in form.
- **Conversions API** (`src/lib/meta.ts`): needs `META_CAPI_TOKEN`. Lead is
  sent by `/api/free-course-lead` with the same event id as the browser Lead
  (Meta de-duplicates). When an opt-in moves to Closed in the CRM (the
  close = they signed up for Base44 with the affiliate link on the call),
  `updateLead` sends Purchase (`META_PURCHASE_VALUE`, default 250 USD).
  Appointment scheduled is only a callback for leads who couldn't set up on
  the first call, so it is never sent to the ad platforms (owner, Nov 9), event id `<lead id>-<status>` so
  repeats don't double count. Email/phone/name are SHA-256 hashed. Use
  `META_TEST_EVENT_CODE` to check events in Events Manager → Test events.
- **TikTok** works the same way: `TikTokPixel.tsx` (pixel
  `DBFUQ5BC77UASCMGN6O0` by default, `NEXT_PUBLIC_TIKTOK_PIXEL_ID` overrides;
  never on `/crm`) and `src/lib/tiktok.ts`
  (Events API v1.3, needs `TIKTOK_EVENTS_TOKEN`). TikTok standard event names:
  opt-in = Lead (TikTok labels it "Submit form"; browser + server, same
  event id), but ad-funnel opt-ins count only when 18+ AND "Right now" is a job answer (`qualifiesForAds`, owner Nov 27 2026; the Nov 24 "any 16+" rule filled the ads with kids; everyone else is still saved and called, just not reported), and
  16-17s are reported without email/phone (`isMinor`), closed = Purchase (no Schedule event), VSL page = ViewContent. `pixelEvent()` in
  `tracking.ts` fires both pixels. Attribution also keeps `ttclid` and the
  `_ttp` cookie. Ad links: `utm_source=tiktok&utm_medium=paid&utm_campaign=__CAMPAIGN_NAME__&utm_content=__CID_NAME__`.
  The dashboard's campaign table splits by `utm_source` (platform).
- **Domain verification**: `NEXT_PUBLIC_META_DOMAIN_VERIFICATION` adds the
  `facebook-domain-verification` meta tag.
- **Ad links** should carry utm tags so the dashboard can split by ad, e.g.
  `https://www.brandacquisition.co/free-training?utm_source=meta&utm_medium=paid&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}`
  (Meta fills the `{{...}}` values in the ad's URL parameters field).
- **`/privacy` and `/terms`** exist now (`src/components/legal/LegalPage.tsx`,
  contact email `CONTACT_EMAIL` there). Plain-English drafts, not lawyer
  reviewed.

## What's intentionally not built yet

- Google Ads / YouTube conversion tracking — only Meta and TikTok are wired
  (see above). Ask before adding other third-party tracking scripts.
- The Typeform → Cal.com and Cal.com → `/thank-you`/`/thank-you-mid`
  redirects live in the site owner's Typeform/Cal.com dashboards, not in
  this codebase (see "Conversion flow" above) — there's nothing to "fix"
  here if that hand-off breaks, it's a config check on those platforms.

**Listen-in on calls** (owner, Dec 16 2026; `settings.ts` `listen_in`, switch
"🎧 Listen-in" in the Dashboard's On calls now box, owner only, **off by
default**). When on, the voice route creates a Twilio conference room
`call-<dialer CallSid>`: the lead is added with the Participants API
(EarlyMedia, dual-channel recording on the lead's leg, StartConferenceOnEnter,
EndConferenceOnExit) and the closer's browser joins it. Status / recording
callbacks carry `?dialer=<CallSid>` so live badges, dial moments, recordings
and AI reviews stay on the same call event. call-status hangs up the closer
when the lead's leg ends unanswered, and hangs up the lead if they answer
after the closer left. `crm_leads.live_call_room` marks a joinable call.
Anyone signed in can 🎧 Listen (muted, `ListenRoom` + `Mode=listen` on the
browser call); only the owner can 🗣️ Whisper (`coach` = closer's CallSid) or
📞 Join, enforced in `joinAsListener` (voice route). Listeners never end the
call and aren't logged as dials. If the room can't be created, the call falls
back to the direct `<Dial><Number>`. Known difference in room mode: the
closer's call timer starts at dial, not at pickup.

**Check-in notes AI** (owner, Dec 16 2026; `callReview.ts`, POST
`/api/crm/customers { id, ai }`): `ai: "overview"` → `aiCheckinOverview`
writes the 🤖 AI notes box above the notes (summary, every question answered,
extra details) into `crm_leads.cust_ai_overview`; `ai: "all"` fills only
empty questions; `ai: <field id>` fills that one question (replaces it).
All read the customer's newest 3 call transcripts (transcribing the newest
recorded call first if none is). AI text is marked "(AI, from the call)".
Opt-in call reviews grade setup → pain → commitment → moving them onto a
FaceTime/Meet (not closing); check-in reviews grade pain → "I need help /
accountability" → booking the Google Meet closing call (not pitching).

**Customers No-show column** (owner, Dec 16 2026): `no_show` in
`CUSTOMER_STATUSES`. Moving a customer there from Mid/High-ticket call booked
saves which one in `crm_leads.cust_noshow_from` (cleared when they leave
No-show); the card shows "🚫 No-show · Mid/High-ticket call (time)". The call
time is kept, and the Text box starts with "missed our scheduled call".
