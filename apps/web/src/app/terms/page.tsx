import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/LegalPage";

export const metadata = {
  title: "Terms of Service · Syla",
  description: "The terms for using Syla.",
};

export default function TermsPage() {
  return (
    <LegalPage
      updated="August 5, 2026"
      title="Terms of Service"
      intro="These terms govern your use of Syla. By creating an account or subscribing, you agree to them."
    >
      <LegalSection title="Who may use Syla">
        <p>
          You must be at least 13 years old. If you are under the age of majority where you live,
          your parent or guardian must agree to these terms for you. You must provide accurate
          account information and keep access to your account secure.
        </p>
      </LegalSection>

      <LegalSection title="What Syla does">
        <p>
          Syla reads course material from Canvas that you choose to connect, keeps it current, and
          provides relevant context to ChatGPT when you ask about your classes. Canvas access is
          read-only. Features may change as the service develops.
        </p>
      </LegalSection>

      <LegalSection title="Your content and permissions">
        <p>
          You keep ownership of content you provide or connect. You give Syla a limited permission
          to store, process, index, and transmit that content only as needed to provide, secure,
          support, and improve the service. You must have the right to connect and use that content.
        </p>
        <p>
          Our handling of personal data is described in the{" "}
          <Link href="/privacy" className="text-accent-ink hover:text-accent">Privacy Policy</Link>.
        </p>
      </LegalSection>

      <LegalSection title="Academic responsibility">
        <p>
          Syla is a study and context tool, not a substitute for your own judgment. AI output can
          be incomplete or wrong. Check important claims against the cited course source and follow
          your school&apos;s academic integrity rules. You remain responsible for work you submit and
          decisions you make using the service.
        </p>
      </LegalSection>

      <LegalSection title="Subscriptions and renewal">
        <p>
          Paid plans renew automatically at the cadence and price shown at checkout until you
          cancel. Stripe processes payments. Taxes may be added where required. You may cancel in
          the billing portal, and access continues through the end of the paid period unless stated
          otherwise at cancellation.
        </p>
        <p>
          We will provide reasonable notice before a price change applies to a future renewal.
          Refund eligibility is governed by the{" "}
          <Link href="/refunds" className="text-accent-ink hover:text-accent">Refund Policy</Link>.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>You may not misuse Syla, including by:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>breaking laws, school rules, or another person&apos;s rights;</li>
          <li>accessing another person&apos;s account or course material without permission;</li>
          <li>probing, disrupting, or bypassing security or usage controls;</li>
          <li>introducing malware or using automated traffic that harms the service;</li>
          <li>reselling the service or using it to build a competing dataset without permission.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Third-party services">
        <p>
          Syla interoperates with services such as Canvas, ChatGPT, and Stripe. Their own terms and
          privacy practices apply to your use of them. Syla is not responsible for third-party
          availability, changes, or content.
        </p>
      </LegalSection>

      <LegalSection title="Syla ownership">
        <p>
          Syla and its software, design, and branding are owned by Syla and its licensors. These
          terms give you a personal, limited, non-transferable right to use the service, not
          ownership of it.
        </p>
      </LegalSection>

      <LegalSection title="Suspension and termination">
        <p>
          You may stop using Syla at any time. We may suspend or terminate access for material
          violations of these terms, security risk, fraud, or legal requirements. Where practical,
          we will give notice and an opportunity to fix the issue.
        </p>
      </LegalSection>

      <LegalSection title="Disclaimers and liability">
        <p>
          To the extent permitted by law, Syla is provided as-is and without warranties of
          uninterrupted availability, accuracy, or fitness for a particular purpose. Syla is not
          liable for indirect, incidental, special, consequential, or punitive damages.
        </p>
        <p>
          To the extent permitted by law, Syla&apos;s total liability for claims related to the service
          is limited to the amount you paid Syla in the 12 months before the claim. Some places do
          not allow certain limitations, so those limitations apply only where lawful.
        </p>
      </LegalSection>

      <LegalSection title="General terms">
        <p>
          California law governs these terms, without regard to conflict-of-law rules. If one part
          is unenforceable, the rest remains effective. These terms and the linked policies are the
          agreement between you and Syla about the service.
        </p>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <p>
          We may update these terms as the service changes. Material changes will be announced
          before they take effect. Questions can be sent to{" "}
          <a href="mailto:founder@usesyla.app" className="text-accent-ink hover:text-accent">
            founder@usesyla.app
          </a>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
