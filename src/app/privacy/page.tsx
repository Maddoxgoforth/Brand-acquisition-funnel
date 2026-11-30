import type { Metadata } from "next";

import LegalPage, { BUSINESS, CONTACT_EMAIL } from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy: Maddox" };

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy Policy"
      sections={[
        {
          heading: "Who we are",
          body: (
            <p>
              This site (brandacquisition.co) is run by {BUSINESS} (&quot;we&quot;, &quot;us&quot;). This policy
              explains what we collect when you use the site, why, and the choices you have.
            </p>
          ),
        },
        {
          heading: "What we collect",
          body: (
            <>
              <p>
                <strong>What you give us:</strong> your name, email and phone number when you sign up for the free
                course or apply, and your answers to any quiz on the site.
              </p>
              <p>
                <strong>Collected automatically:</strong> pages you visit, the ad or link that brought you here
                (for example UTM tags and Meta&apos;s click id), your IP address, browser type, and cookies or
                similar identifiers set by us and by the services listed below.
              </p>
            </>
          ),
        },
        {
          heading: "How we use it",
          body: (
            <ul className="list-disc space-y-1 pl-5">
              <li>To give you the free course and contact you about it by phone and email, and by text if you agreed to texts.</li>
              <li>To follow up about our paid coaching programs if they fit what you told us.</li>
              <li>To see which pages and ads work, and to improve the site and our advertising.</li>
              <li>To keep the site secure and comply with the law.</li>
            </ul>
          ),
        },
        {
          heading: "Advertising pixels (Meta and TikTok)",
          body: (
            <>
              <p>
                We use the Meta Pixel and Conversions API and the TikTok Pixel and Events API. They tell Meta
                (Facebook and Instagram) and TikTok when you visit a page or sign up, so we can measure our ads and
                show them to people who are likely to be interested. Before anything is sent, your email and phone number are converted into an
                unreadable code (hashed). Meta and TikTok may use this information as described in their own privacy
                policies.
              </p>
              <p>
                You can change how your activity is used for ads in your Facebook, Instagram and TikTok ad settings,
                and you can block cookies in your browser.
              </p>
            </>
          ),
        },
        {
          heading: "Texts and calls",
          body: (
            <p>
              If you sign up, we may call you about your sign-up and our programs. We send marketing and follow-up
              texts only if you tick the optional text message box on our form. Message frequency varies, up to 8 per
              month. Message and data rates may apply. Reply STOP to opt out at any time, or HELP for help. Agreeing
              to texts is not a condition of getting the free course or buying anything. We do not share mobile
              numbers, text message opt-in data or consent with third parties or affiliates for their marketing or
              promotional purposes. We share them only with providers that help us send the texts (such as Twilio).
            </p>
          ),
        },
        {
          heading: "Who we share it with",
          body: (
            <>
              <p>
                We don&apos;t sell your personal information. We share it only with the services that help us run
                the business: hosting and database (Vercel, Neon), calling (Twilio), team messaging (Discord, Slack),
                email (Kit), video (Wistia), payments (Whop), and advertising (Meta, TikTok), each only for what they do for
                us. We may also share information if the law requires it.
              </p>
            </>
          ),
        },
        {
          heading: "How long we keep it",
          body: <p>We keep your information while it&apos;s useful for the reasons above, then delete it.</p>,
        },
        {
          heading: "Your choices and rights",
          body: (
            <p>
              You can ask us to see, correct or delete your information, or to stop contacting you, by emailing{" "}
              <a className="text-accent underline" href={`mailto:${CONTACT_EMAIL}`}>
                {CONTACT_EMAIL}
              </a>
              . Depending on where you live (for example California or the EU), you may have more rights, and we
              will honor them.
            </p>
          ),
        },
        {
          heading: "Children",
          body: (
            <p>
              The site is not meant for children under 13, and we don&apos;t knowingly collect their information.
            </p>
          ),
        },
        {
          heading: "Changes",
          body: <p>If we change this policy, we&apos;ll update the date at the top of this page.</p>,
        },
      ]}
    />
  );
}
