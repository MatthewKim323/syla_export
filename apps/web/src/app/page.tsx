import Link from "next/link";
import { ArrowRight, Lock } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { AnswerSurface } from "@/components/landing/AnswerSurface";
import { BrainConvergence } from "@/components/landing/BrainConvergence";
import { ChangeTimeline } from "@/components/landing/ChangeTimeline";
import { Figure, FigAsk, FigConnect, FigGround } from "@/components/landing/Figures";
import { Footer } from "@/components/landing/Footer";
import { Beat, Cta, Feature, Shell } from "@/components/landing/Frame";
import { HonestyBand } from "@/components/landing/HonestyBand";
import { Motion } from "@/components/landing/Motion";
import { Nav } from "@/components/landing/Nav";
import { NoteSurface } from "@/components/landing/NoteSurface";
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
    "Connect your Canvas courses once. ChatGPT and Claude answer from your actual lecture slides, with the file and page they came from.",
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
  const signedIn = await isSignedIn();

  return (
    <>
      <Motion />
      <Nav signedIn={signedIn} />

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
        <section className="relative overflow-hidden pb-24 pt-[calc(64px+4rem)] sm:pt-[calc(64px+5.5rem)]">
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
                {/* A feature announcement, pointing at the section that shows
                    it. Not a stat: the file count belongs to the proof strip a
                    few lines below and the school belongs to the same place, so
                    putting either here means saying it twice in one fold. */}
                <Link
                  href="#notes"
                  className="mb-8 inline-flex items-center gap-2.5 rounded-full border border-line bg-card py-1 pl-1 pr-3.5 transition hover:bg-surface-2"
                >
                  <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-on-accent">
                    New
                  </span>
                  <span className="text-[12.5px] text-ink-soft">
                    Lecture notes, written for you
                  </span>
                  <ArrowRight size={12} className="text-ink-faint" />
                </Link>

                <h1 className="display display-hero text-ink">
                  Your classes, inside the AI you already use.
                </h1>

                <p className="mt-7 max-w-[30rem] text-[16.5px] leading-relaxed text-ink-soft">
                  Connect Canvas once. ChatGPT and Claude answer from your real lecture
                  slides and deadlines, and tell you the file and page it came from.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <Cta href="/waitlist">Request access</Cta>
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
              Three classes, 345 indexed materials, answering in ChatGPT and Claude.
            </p>
            <p className="label-fig shrink-0">Private beta · UC Santa Barbara</p>
          </Shell>
        </section>

        {/* ── the distinction ───────────────────────────────────────────────
            A manifesto beat, set at section scale in the softer ink. Muted type
            at a large size reads as an aside from the author rather than as
            another feature heading. */}
        <section className="py-24 sm:py-32">
          <Shell>
            <Reveal>
              <h2 className="display display-section max-w-[24ch] text-ink-soft">
                Syla is not another chatbot. It is the layer underneath the one you already
                talk to.
              </h2>
              <p className="mt-8 max-w-[46rem] text-[16px] leading-relaxed text-ink-soft">
                You do not need a second assistant, and you would not use one. You need the
                one you open every day to stop guessing about your semester: to know what
                your professor actually posted, what moved, and what is on the exam.
              </p>
            </Reveal>
          </Shell>
        </section>

        {/* ── how it works ──────────────────────────────────────────────────── */}
        <section id="how" className="scroll-mt-24 pb-24 sm:pb-32">
          <Shell>
            <Reveal>
              <div className="figcols grid border-t border-[var(--color-line-faint)] pt-10 md:grid-cols-3">
                <Figure n="Fig 0.1" title="Connect Canvas once" drawing={<FigConnect />}>
                  A browser extension reads your courses using the Canvas session you already
                  have. You pick which classes. Nothing is submitted, posted, or changed.
                </Figure>
                <Figure n="Fig 0.2" title="Everything becomes citable" drawing={<FigGround />}>
                  Slides, readings, and announcements are split into passages that never span
                  a page, so every one of them can name the slide it came from.
                </Figure>
                <Figure n="Fig 0.3" title="Ask wherever you already are" drawing={<FigAsk />}>
                  No new app. Your assistant gains access through one connection, and
                  switching from ChatGPT to Claude costs you nothing.
                </Figure>
              </div>
            </Reveal>
          </Shell>
        </section>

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
        <section className="pb-24 sm:pb-32">
          <Shell>
            <Reveal>
              <div className="mb-12 flex flex-wrap items-end justify-between gap-4 border-t border-[var(--color-line-faint)] pt-10">
                <h2 className="display max-w-[30ch] text-[28px] leading-[1.15] text-ink">
                  A midterm moving a week earlier is the kind of thing you find out too late.
                </h2>
                <p className="label-fig pb-1.5">Compared against the last sync</p>
              </div>
              <ChangeTimeline />
            </Reveal>
          </Shell>
        </section>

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

        {/* ── 3.0 notes ─────────────────────────────────────────────────────── */}
        <Feature
          id="notes"
          n="3.0"
          name="Lecture notes"
          title="Notes for a lecture you missed, written before you asked."
          artifact={
            <Reveal>
              <NoteSurface />
            </Reveal>
          }
        >
          <p>
            When new slides appear, Syla writes the notes: every concept defined, every
            formula rendered properly with its variables named, every graph explained, and
            the places students lose marks called out.
          </p>
          <p>
            Not a summary. The bar is that someone who missed the lecture can read it and sit
            the exam. Every section names the slide it came from, so you can check.
          </p>
        </Feature>

        {/* ── the one dark moment ───────────────────────────────────────────── */}
        <HonestyBand />

        {/* ── integrity ─────────────────────────────────────────────────────── */}
        <section id="integrity" className="scroll-mt-24 py-24 sm:py-32">
          <Shell>
            <Reveal>
              <div className="grid gap-10 md:grid-cols-2 md:gap-16">
                <h2 className="display display-section text-ink">
                  This is not a way to cheat.
                </h2>
                <div className="max-w-[34rem] space-y-4 text-[15.5px] leading-relaxed text-ink-soft md:pt-2">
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
          </Shell>
        </section>

        {/* ── pricing ───────────────────────────────────────────────────────── */}
        <section id="pricing" className="scroll-mt-24 pb-24 sm:pb-32">
          <Shell>
            <Reveal>
              <div className="border-t border-[var(--color-line-faint)] pt-10">
                <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
                  <h2 className="display text-[30px] leading-tight text-ink">What it costs</h2>
                  <p className="label-fig">Free while in early access</p>
                </div>
                <Pricing />
              </div>
            </Reveal>
          </Shell>
        </section>

        {/* ── close ─────────────────────────────────────────────────────────── */}
        <section className="pb-32 pt-8">
          <Shell>
            <Reveal>
              <Beat title={<>Set it up once, at the start of a term.</>}>
                <p>
                  Then stop explaining your semester to a model that has never seen it.
                </p>
              </Beat>
              <div className="mt-10 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
                <Cta href="/waitlist">Request access</Cta>
                <Link
                  href="/privacy"
                  className="text-[13.5px] text-ink-faint transition hover:text-ink"
                >
                  Read the privacy policy
                </Link>
              </div>
            </Reveal>
          </Shell>
        </section>
      </main>

      <Footer />
    </>
  );
}
