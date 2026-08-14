import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/LegalPage";

export const metadata = {
  title: "Refund Policy · Syla",
  description: "When and how Syla subscription charges can be refunded.",
};

export default function RefundPolicyPage() {
  return (
    <LegalPage
      updated="August 5, 2026"
      title="Refund Policy"
      intro="We want the policy to be simple enough that a student can understand it before paying."
    >
      <LegalSection title="First payment">
        <p>
          Your first Syla subscription charge is eligible for a full refund when you request it
          within 7 calendar days of the charge.
        </p>
      </LegalSection>

      <LegalSection title="Renewal payments">
        <p>
          A renewal charge is eligible for a full refund when you request it within 3 calendar days
          and you have not meaningfully used paid Syla features after the renewal. Outside those
          windows, subscription periods are generally non-refundable and are not prorated, except
          where required by law.
        </p>
      </LegalSection>

      <LegalSection title="Cancellation">
        <p>
          You can cancel before renewal from the Stripe billing portal in your Syla plan settings.
          Cancellation stops the next charge. Your paid access continues until the end of the
          current billing period.
        </p>
      </LegalSection>

      <LegalSection title="Requesting a refund">
        <p>
          Email{" "}
          <a href="mailto:founder@usesyla.app" className="text-accent-ink hover:text-accent">
            founder@usesyla.app
          </a>{" "}
          from the email on your Syla account and include the charge date. We will confirm whether
          the request qualifies. Approved refunds return to the original payment method, and your
          bank or card issuer controls how long the credit takes to appear.
        </p>
        <p>
          A refund does not automatically delete your Syla data. Data controls are described in the{" "}
          <Link href="/privacy" className="text-accent-ink hover:text-accent">Privacy Policy</Link>.
        </p>
      </LegalSection>

      <div className="rule-fade my-10" />
      <p className="text-[13px] text-ink-faint">
        Nothing in this policy limits refund rights that cannot be waived under applicable law.
      </p>
    </LegalPage>
  );
}
