import Link from "next/link";
import { Wordmark } from "@/components/ui";

export const metadata = {
  title: "Help · Syla",
  description: "How Syla works, what it can see, and what to do when something looks wrong.",
};

/**
 * The questions students actually ask, answered before they become emails.
 *
 * Public on purpose: half the audience has no account yet and is deciding
 * whether to trust the thing, and a help page behind a login answers nobody.
 * Registered in lib/public-paths.ts and pinned by eval:public-paths, because
 * that rule has been wrong three times before and every time the person it
 * failed was someone who could not report it.
 *
 * Written to be scanned on a phone between classes. Each answer leads with
 * the sentence that resolves it; detail follows for whoever wants it.
 */

const FAQS: { q: string; a: React.ReactNode }[] = [
  {
    q: "Does Syla see my Canvas password?",
    a: (
      <>
        No, never. The extension reads Canvas through the session you already
        have in your browser, the same way the Canvas website itself does. Your
        password, and your school login with its Duo or SSO steps, are never
        sent to Syla.
      </>
    ),
  },
  {
    q: "What can ChatGPT actually see?",
    a: (
      <>
        Only the passages relevant to the question you just asked, with
        citations, never a bulk export of your coursework. Every request is
        logged, and you can read exactly what any assistant retrieved under{" "}
        <Link href="/settings/data" className="text-accent-ink hover:text-accent">
          Settings → Privacy &amp; data
        </Link>
        .
      </>
    ),
  },
  {
    q: "Can Syla submit assignments or change anything in Canvas?",
    a: (
      <>
        No. Every tool Syla exposes is read-only. There is no code path that
        submits, posts, edits, or deletes anything in Canvas, and no plan to
        add one. An assistant can help you prepare work; a person presses
        submit.
      </>
    ),
  },
  {
    q: "ChatGPT answered something wrong about my class. What do I do?",
    a: (
      <>
        First check the citation: every Syla-grounded answer names the file and
        page it came from, so you can see whether the source is stale or the
        model over-reached past it. If a deadline or grade looks wrong, sync
        again from the extension, then check the course page in Syla. Still
        wrong? Report it: wrong answers about deadlines are the thing we most
        want to hear about.
      </>
    ),
  },
  {
    q: "My sync says a course failed or files are restricted.",
    a: (
      <>
        Some schools lock the Files tab while leaving modules readable; Syla
        recovers what it can through modules and tells you what it could not
        reach. If the sync says Canvas signed you out, open a Canvas tab, sign
        in, and sync again. The popup&apos;s activity log shows exactly what
        happened to every course.
      </>
    ),
  },
  {
    q: "How do I disconnect or delete everything?",
    a: (
      <>
        <Link href="/connections" className="text-accent-ink hover:text-accent">
          Connections
        </Link>{" "}
        disconnects an assistant or a browser in one click, effective
        immediately. Deleting a course removes its files and index. Deleting
        your account (
        <Link href="/settings/data" className="text-accent-ink hover:text-accent">
          Settings → Privacy &amp; data
        </Link>
        ) removes everything, including stored files. Your Canvas account is
        untouched by any of it.
      </>
    ),
  },
  {
    q: "Is this academic dishonesty?",
    a: (
      <>
        Syla organizes your own course material and gives your AI honest,
        cited access to it, the same materials you can already read, search,
        and study. It does not take exams, write submissions, or act as you.
        Your school&apos;s policies on AI assistance still apply to how you
        use what your assistant tells you.
      </>
    ),
  },
  {
    q: "Something else is broken.",
    a: (
      <>
        Email{" "}
        <a
          href="mailto:founder@usesyla.app"
          className="text-accent-ink hover:text-accent"
        >
          founder@usesyla.app
        </a>{" "}
        and a real person reads it. If an error screen gave you a request id,
        include it: it turns minutes of description into a one-line lookup.
        Signed in, the fastest path is the account menu&apos;s{" "}
        <span className="text-ink">Report a problem</span>, which pre-fills
        what we need.
      </>
    ),
  },
];

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 pb-24 pt-12">
      <Link href="/" aria-label="Syla home">
        <Wordmark height={28} />
      </Link>

      <h1 className="display mt-10 text-[34px] leading-tight text-ink">Help</h1>
      <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-ink-soft">
        Short answers to the questions that matter. Anything unanswered here is
        an email away, and a person replies.
      </p>

      <dl className="mt-12 space-y-10">
        {FAQS.map((f) => (
          <div key={f.q}>
            <dt className="text-[16px] font-medium tracking-[-0.01em] text-ink">{f.q}</dt>
            <dd className="mt-2 max-w-[60ch] text-[14.5px] leading-relaxed text-ink-soft">
              {f.a}
            </dd>
          </div>
        ))}
      </dl>

      <p className="mt-16 border-t border-line pt-6 text-[13px] text-ink-faint">
        See also the{" "}
        <Link href="/privacy" className="text-accent-ink hover:text-accent">
          privacy policy
        </Link>
        , the{" "}
        <Link href="/terms" className="text-accent-ink hover:text-accent">
          terms
        </Link>
        , and{" "}
        <Link href="/docs/agents" className="text-accent-ink hover:text-accent">
          docs for building on Syla
        </Link>
        .
      </p>
    </div>
  );
}
