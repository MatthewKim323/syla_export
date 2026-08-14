import Link from "next/link";
import { Sparkles } from "lucide-react";

export const metadata = {
  title: "Privacy Policy · Syla",
  description: "What Syla collects, why, and what it never does.",
};

/**
 * Privacy policy.
 *
 * Required by Chrome Web Store policy for any extension that handles user data,
 * and it must match the disclosures made on the dashboard exactly. Written to
 * be read rather than to be survived: the store also requires that the policy
 * is not the only place disclosure happens, so the same statements appear in
 * the extension's own consent screen.
 */

const UPDATED = "15 August 2026";

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-9 scroll-mt-8">
      <h2 className="text-[19px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
      <div className="mt-2.5 space-y-3 text-[14.5px] leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh">
      <main className="mx-auto max-w-2xl px-6 pb-24 pt-12">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent text-on-accent">
            <Sparkles size={16} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em]">Syla</span>
        </Link>

        <div className="label-mono mb-3 mt-8">Updated {UPDATED}</div>
        <h1 className="text-[34px] font-medium leading-tight tracking-[-0.02em]">Privacy Policy</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">
          Syla connects your course material to the AI assistant you already use. This policy
          describes exactly what that involves, in the order it actually happens.
        </p>

        <Section title="The short version">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Syla never receives your Canvas password, and never asks for it.</li>
            <li>
              Your course material is read in your own browser, using the Canvas session you
              already have, and only for courses you explicitly select.
            </li>
            <li>Syla does not sell your data, and does not use it for advertising.</li>
            <li>
              An AI assistant receives only the specific course context it requests, on the request
              it requests it. Connecting Syla does not hand your whole term to anyone.
            </li>
            <li>You can delete any course, or your whole account, at any time.</li>
          </ul>
        </Section>

        <Section title="What Syla collects">
          <p>
            <strong className="text-ink">Account information.</strong> Your email address, and your
            name if you sign in with Google. Used to identify your account and to contact you about
            the service.
          </p>
          <p>
            <strong className="text-ink">Course material from Canvas.</strong> For courses you
            select: course names, instructors, terms, assignment titles and due dates, submission
            status and grades, announcements, course pages, and course files such as lecture slides
            and readings. Text is extracted from those files so it can be searched.
          </p>
          <p>
            <strong className="text-ink">Usage records.</strong> When a sync ran, what changed, and
            which assistant connections exist. Used to show you sync status and to operate the
            service.
          </p>
          <p>
            Syla does <strong className="text-ink">not</strong> collect your browsing history,
            keystrokes, passwords, authentication cookies, location, or any page outside Canvas. The
            extension reads only Canvas. It starts from a tab where you click Syla, and it can
            later read the Canvas site in the background only if you explicitly enable automatic
            sync for that site.
          </p>
        </Section>

        <Section title="How Canvas access works">
          <p>
            Syla does not log in to Canvas as you and does not store Canvas credentials. The browser
            extension runs in a tab where you are already signed in and reads Canvas&apos;s own API
            using the session your browser already holds. That session never leaves your device.
          </p>
          <p>
            Only courses you check in the extension are read. Reading is read-only: Syla never
            submits work, posts, changes, or deletes anything in Canvas.
          </p>
          <p>
            If you enable automatic sync, Chrome grants Syla access to that one Canvas origin so
            selected courses can stay current in the background. The permission is optional, is
            removed when you turn automatic sync off, and never grants background access to other
            sites.
          </p>
        </Section>

        <Section title="How your data is used">
          <p>
            Course material is organised into a per-course index so an authorised AI assistant can
            answer questions about your classes with references back to the original file and page.
            That is the single purpose of the product, and the data is used for nothing else.
          </p>
          <p>
            Small amounts of text are sent to model providers to create search indexes and to answer
            your questions. Providers are used under agreements that prohibit training on the data
            sent to them.
          </p>
          <p>
            Syla does not sell or rent your data, does not share it with data brokers or advertising
            platforms, and does not use it for personalised advertising or credit decisions.
          </p>
        </Section>

        <Section title="What assistants can see" id="what-assistants-can-see">
          <p>
            When you connect ChatGPT, it can call Syla and receive
            course context relevant to what you ask. It does not receive your entire academic
            history, and it receives nothing unless a request is made.
          </p>
          <p>
            The same applies to any tool or script you connect with an agent token you created:
            it reads through the same tools, under the scopes you chose, and nothing more.
          </p>
          <p>
            Assistant and agent connections are individually revocable from your Syla settings,
            and revoking one takes effect immediately.
          </p>
        </Section>

        <Section title="What Syla remembers about your studying">
          <p>
            On paid plans, Syla keeps a record of the questions you ask it: the wording, the class,
            the time, and whether your own materials turned out to contain an answer. It uses this
            to notice which topics you come back to on different days, so an assistant can tell a
            first question from a fourth instead of repeating the same explanation.
          </p>
          <p>
            Syla cannot see your answers, your work, or your grades, so it does not record or infer
            anything about how well you understand a subject. It stores what you asked, never a
            judgement about you, and nothing here is ever shown to your school or your instructor.
          </p>
          <p>
            You can read the whole of it under Settings, on the Privacy &amp; data page, in the
            same words an assistant receives, and erase all of it there with one button. It is kept for 90 days. On the free
            plan it is not recorded at all.
          </p>
          <p>
            Separately, Syla keeps a copy of search queries and which documents came back, so that
            when the search is changed it can be checked against real questions rather than only
            the ones its author invented. These records hold the question, the files and page
            numbers returned, and how confident the match was. They never hold the text of your
            materials, and they are covered by the same erase button and deleted after 60 days.
          </p>
        </Section>

        <Section title="Cookies">
          <p>
            Syla sets first-party cookies only. A session cookie keeps you signed in. Two small
            cookies support understanding how people find Syla: a random visitor identifier, and,
            if you arrived through a creator&apos;s link, which link that was. They identify a
            browser to Syla only, are never shared with anyone, and are not used to track you
            across other sites. There are no third-party analytics or advertising cookies.
          </p>
          <p>
            Like almost every web service, Syla&apos;s servers briefly process IP addresses to
            rate-limit abuse and keep the service available. They are not used to build profiles.
          </p>
        </Section>

        <Section title="Human access">
          <p>
            Syla staff do not read your course material. Access is limited to cases where you
            explicitly ask for help with a specific problem, where it is necessary to investigate
            abuse or a security incident, or where the law requires it. Aggregate and anonymised
            counts are used to operate and improve the service.
          </p>
        </Section>

        <Section title="Storage and security">
          <p>
            Data is stored on managed infrastructure in the United States. Traffic is encrypted in
            transit with HTTPS, and data is encrypted at rest. Access is isolated per account at the
            database level, so one student&apos;s material is not reachable from another&apos;s
            session.
          </p>
          <p>
            Credentials Syla issues, including browser and assistant connection tokens, are stored
            only as cryptographic hashes.
          </p>
        </Section>

        <Section title="Your controls">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Change which courses are connected at any time, from the extension.</li>
            <li>Delete a course, which removes its material, index, and stored files.</li>
            <li>Disconnect a browser, which stops all syncing from that device.</li>
            <li>Revoke an assistant connection, which takes effect on its next request.</li>
            <li>Erase what Syla has noticed about your studying, without affecting anything else.</li>
            <li>Delete your account, which removes everything associated with it.</li>
          </ul>
          <p>
            Deleted material is removed from live systems promptly and from backups within 30 days.
          </p>
        </Section>

        <Section title="Retention">
          <p>
            Course material is kept while the course is connected and your account is active. If you
            delete a course or your account, it is deleted. Inactive accounts are removed after 24
            months of no activity.
          </p>
        </Section>

        <Section title="Children">
          <p>
            Syla is intended for university and college students and is not directed at children
            under 13. Accounts are not knowingly created for them.
          </p>
        </Section>

        <Section title="Changes and contact">
          <p>
            Material changes to this policy will be announced in the product before they take
            effect. Questions, requests for a copy of your data, or deletion requests:{" "}
            <a href="mailto:founder@usesyla.app" className="text-accent-ink hover:text-accent">
              founder@usesyla.app
            </a>
            .
          </p>
        </Section>

        <div className="rule-fade my-10" />
        <p className="text-[13px] text-ink-faint">
          Syla is not affiliated with, endorsed by, or sponsored by Instructure, Canvas, or OpenAI.
        </p>
      </main>
    </div>
  );
}
