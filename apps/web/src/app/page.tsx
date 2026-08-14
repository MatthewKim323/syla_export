import Link from "next/link";
import { Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { currentAttribution, currentVisitorId, recordStep } from "@/lib/funnel";
import { signupCta } from "@/lib/signups";
import { AnswerSurface } from "@/components/landing/AnswerSurface";
import { BrainConvergence } from "@/components/landing/BrainConvergence";
import { ChangeTimeline } from "@/components/landing/ChangeTimeline";
import { Figure, FigAsk, FigConnect, FigGround } from "@/components/landing/Figures";
import { Footer } from "@/components/landing/Footer";
import { Band, Beat, Cta, Feature, Shell } from "@/components/landing/Frame";
import { HonestyBand } from "@/components/landing/HonestyBand";
import { Motion } from "@/components/landing/Motion";
import { Nav } from "@/components/landing/Nav";
import { Pricing } from "@/components/landing/Pricing";
import { Reveal } from "@/components/landing/Reveal";
import { SemesterChart } from "@/components/landing/SemesterChart";

/**
 * The landing page.
 *
 * One job: make a student understand, before they scroll, that this is not
 * another chatbot. "AI for students" is a category crowded enough that being
 * mistaken for the rest of it is the default outcome rather than a risk.
 *
 * The argument runs in one line and the page never leaves it: you already use
 * ChatGPT, it does not know what class you are in, Syla is the part that does.
 *
 * ── How this page is built ──────────────────────────────────────────────────
 *
 * Every section carries a real artifact, and each artifact is built from the
 * primitives the product actually renders rather than drawn for the page. The
 * lecture note uses `.callout` and the same KaTeX call as the reader; the
 * semester chart sizes its bars by share-of-course exactly as
 * `packages/core/src/workload.ts` does; the citation chip resolves to the slide
 * because that is what it does in the product. Where copy and artifact would
 * disagree, the artifact wins, which is a constraint on what this page is
 * allowed to claim, and the point of doing it this way.
 *
 * Sections are numbered. A number is a claim that the page has an order and
 * that somebody chose it, which is most of what separates a product page from
 * a pile of features.
 *
 * Motion is Lenis plus one GSAP context (`components/landing/Motion.tsx`), and
 * it is the only client component here. Everything else is server-rendered.
 *
 * ── Public ──────────────────────────────────────────────────────────────────
 *
 * `proxy.ts` exempts `/` specifically. A landing page that redirects a stranger
 * to a sign-in form has failed at the only thing it was for.
 */

export const metadata = {
  title: "Syla — your classes, inside ChatGPT",
  description:
    "Connect your Canvas courses once. ChatGPT answers from your actual lecture slides, with the file and page it came from.",
};

/**
 * Rendered per request, but only just.
 *
 * The single dynamic thing on this page is whether the nav says "Sign in" or
 * "Open Syla", which needs the session. It is deliberately wrapped so a failure
 * to read a session a stranger does not have cannot take the page down, and so
 * everything else stays static.
 */
export const dynamic = "force-dynamic";

async function isSignedIn(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return !!user;
  } catch {
    return false;
  }
}

export default async function LandingPage() {
  const [signedIn, cta] = await Promise.all([isSignedIn(), signupCta()]);

  /*
   * The denominator for everything else.
   *
   * Fired on render rather than from the browser, so it does not depend on
   * JavaScript running, an ad blocker allowing it, or a third-party script
   * loading. The dedup index makes this one row per visitor no matter how many
   * times the page re-renders.
   */
  const [visitorId, attribution] = await Promise.all([currentVisitorId(), currentAttribution()]);
  void recordStep("landing_view", { visitorId, attribution });

  return (
    <>
      <Motion />
      <Nav signedIn={signedIn} cta={cta} />

      <main>
        {/* ── hero ──────────────────────────────────────────────────────────
            No gradient field. This reverses docs/SURFACE.md §6, which moved the
            aurora onto the signed-out surfaces: on a full-width hero it read as
            a blue wash sitting on top of the page rather than as light behind
            it, and it was the first thing anyone noticed instead of the
            headline. A flat ground and a serif at this size carry the surface
            on their own.

            The section still runs to the very top of the document and carries
            the fixed nav's height in its own top padding, so content clears the
            nav rather than starting under it. `overflow-hidden` stays for the
            artifact that bleeds past the right edge. */}
        {/* Top padding clears the nav, which is two rows on a phone (links moved
            into a second row rather than vanishing) and one from `md` up. */}
        <section className="relative overflow-hidden pb-16 pt-[calc(96px+3rem)] md:pb-20 md:pt-[calc(64px+5.5rem)]">
          <Shell>
            {/* Copy left, artifact right, artifact running off the edge.
             *
             * The stacked version put a wide window under a wide headline, which
             * is the arrangement every SaaS page uses and it reads as a template.
             * Side by side, the headline gets to be the size it wants to be and
             * the artifact gets depth from leaving the frame rather than from
             * being large. It also means the fold carries the claim *and* the
             * proof instead of making somebody scroll for the proof. */}
            <div className="grid items-center gap-16 lg:grid-cols-[minmax(0,45%)_minmax(0,55%)] lg:gap-10">
              <div>
                <h1 className="display display-hero text-ink">
                  Your classes, inside the AI you already use.
                </h1>

                <p className="mt-7 max-w-[30rem] text-[16.5px] leading-relaxed text-ink-soft">
                  Connect Canvas once. ChatGPT answers from your real lecture slides and
                  deadlines, and tells you the file and page it came from.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <Cta href={cta.href}>{cta.label}</Cta>
                  <Link
                    href="/login"
                    className="text-[13.5px] text-accent-ink transition hover:text-accent"
                  >
                    Already have an account
                  </Link>
                </div>

                {/* Said here rather than in a FAQ, because it is the first
                    objection and the one that stops people signing up. */}
                <p className="mt-6 flex items-start gap-2 text-[13px] leading-relaxed text-ink-faint">
                  <Lock size={13} className="mt-0.5 shrink-0" />
                  Syla never sees your Canvas password. It reads the session already open in
                  your own browser, only for the classes you pick.
                </p>
              </div>

              {/* Runs past the right gutter and off the viewport, clipped by the
                  section rather than by the document. `stage` pools light under
                  it: bounded to the object, so it reads as the ground being lit
                  rather than as a wash laid over the page. */}
              <div className="stage lg:-mr-[7vw] lg:pl-4">
                <AnswerSurface />
              </div>
            </div>
          </Shell>
        </section>

        {/* ── an honest proof line ──────────────────────────────────────────
            Where a company with customers puts its logo wall. We have neither
            logos nor a number worth printing, and a fabricated one would be
            noticed by exactly the audience we want. */}
        <section className="border-y border-[var(--color-line-soft)] bg-sidebar">
          <Shell className="flex flex-col gap-3 py-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-[58ch] text-[14px] text-ink-soft">
              <span className="font-medium text-ink">Running on real courses today.</span>{" "}
              Three classes, 345 indexed materials, answering in ChatGPT.
            </p>
            <p className="label-fig shrink-0">Private beta</p>
          </Shell>
        </section>

        {/* ── the distinction ───────────────────────────────────────────────
            A manifesto beat, set at section scale in the softer ink. Muted type
            at a large size reads as an aside from the author rather than as
            another feature heading. */}
        {/* No rule: this follows the proof band, which already has borders of
            its own, and two horizontal lines a few pixels apart read as a
            mistake rather than as structure. */}
        <Band rule={false}>
          <Reveal>
            <h2 className="display display-section max-w-[24ch] text-ink-soft">
              Syla is not another chatbot. It is the layer underneath the one you already
              talk to.
            </h2>
            <p className="mt-8 max-w-[46rem] text-[16px] leading-relaxed text-ink-soft">
              You do not need a second assistant, and you would not use one. You need the
              one you open every day to stop guessing about your term: to know what
              your professor actually posted, what moved, and what is on the exam.
            </p>
          </Reveal>
        </Band>

        {/* ── how it works ──────────────────────────────────────────────────── */}
        <Band id="how">
          <Reveal>
            <div className="figcols grid md:grid-cols-3">
                <Figure n="Fig 0.1" title="Connect Canvas once" drawing={<FigConnect />}>
                  A browser extension reads your courses using the Canvas session you already
                  have. You pick which classes. Nothing is submitted, posted, or changed.
                </Figure>
                <Figure n="Fig 0.2" title="Everything becomes citable" drawing={<FigGround />}>
                  Slides, readings, and announcements are split into passages that never span
                  a page, so every one of them can name the slide it came from.
                </Figure>
                <Figure n="Fig 0.3" title="Ask wherever you already are" drawing={<FigAsk />}>
                  No new chatbot. ChatGPT calls Syla automatically when your question needs
                  course context, then answers in the conversation you already opened.
                </Figure>
            </div>
          </Reveal>
        </Band>

        {/* ── 1.0 the Brain ─────────────────────────────────────────────────── */}
        <Feature
          n="1.0"
          name="Classroom Brains"
          title="Every class gets a brain that keeps up."
          artifact={
            <Reveal>
              <BrainConvergence />
            </Reveal>
          }
        >
          <p>
            A syllabus, forty lecture decks, an announcement from July, a problem set, three
            past exams and a dataset are not a folder. Syla turns them into one structured
            understanding of the course, scoped so an answer about ECON never quietly
            arrives from your statistics class.
          </p>
          <p>
            It re-checks every few hours on its own. New slides are indexed within minutes of
            being posted.
          </p>
        </Feature>

        {/* ── what changed ──────────────────────────────────────────────────── */}
        <Band>
          <Reveal>
            <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <h2 className="display max-w-[30ch] text-[28px] leading-[1.15] text-ink">
                A midterm moving a week earlier is the kind of thing you find out too late.
              </h2>
              <p className="label-fig pb-1.5">Compared against the last sync</p>
            </div>
            <ChangeTimeline />
          </Reveal>
        </Band>

        {/* ── 2.0 the semester ──────────────────────────────────────────────── */}
        <Feature
          n="2.0"
          name="Cross-course planning"
          title="The week that ruins you is the one no single class can see."
          artifact={
            <Reveal>
              <div data-parallax="4">
                <SemesterChart />
              </div>
            </Reveal>
          }
        >
          <p>
            Each course&rsquo;s own page looks reasonable. Syla is looking at all of them at
            once, and it measures work by share of your grade rather than by points, because
            a 20-point midterm in one class and a 20-point lab in another are not remotely
            the same thing.
          </p>
          <p>
            Ask your assistant what to do tonight and it answers from your whole term, not
            from one syllabus.
          </p>
        </Feature>

        {/* ── the one dark moment ───────────────────────────────────────────── */}
        <HonestyBand />

        {/* ── integrity ─────────────────────────────────────────────────────── */}
        {/* No rule: this follows the dark band, whose own edge is the strongest
            boundary on the page. */}
        <Band id="integrity" rule={false}>
          <Reveal>
            <div className="grid items-start gap-10 md:grid-cols-2 md:gap-16">
              <h2 className="display display-section text-ink">
                This is not a way to cheat.
              </h2>
              <div className="max-w-[34rem] space-y-4 text-[15.5px] leading-relaxed text-ink-soft">
                <p>
                  Syla helps you find what your professor said, understand it, keep track of
                  what is due, and prepare. It does not sit exams, submit work, or act as
                  you anywhere.
                </p>
                <p>
                  Nothing here is hidden from your school, because nothing here touches your
                  school. Syla reads your own course material and answers from it, and your
                  instructor is never shown anything.
                </p>
                <p>
                  It is the same material you were given, organised so the assistant you
                  already use stops making things up about it.
                </p>
              </div>
            </div>
          </Reveal>
        </Band>

        {/* ── pricing ───────────────────────────────────────────────────────── */}
        <Band id="pricing">
          <Reveal>
            <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
              <h2 className="display text-[30px] leading-tight text-ink">What it costs</h2>
              <p className="label-fig">One free class. Upgrade anytime.</p>
            </div>
            <Pricing cta={cta} />
          </Reveal>
        </Band>

        {/* ── close ─────────────────────────────────────────────────────────── */}
        <Band rule={false} className="pb-24 sm:pb-28">
          <Reveal>
            <Beat title={<>Set it up once, at the start of a term.</>}>
              <p>
                Then stop explaining your classes to a model that has never seen them.
              </p>
            </Beat>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
              <Cta href={cta.href}>{cta.label}</Cta>
              <Link
                href="/privacy"
                className="text-[13.5px] text-ink-faint transition hover:text-ink"
              >
                Read the privacy policy
              </Link>
            </div>
          </Reveal>
        </Band>
      </main>

      <Footer cta={cta} />
    </>
  );
}
