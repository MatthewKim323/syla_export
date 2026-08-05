"use client";

import { useEffect } from "react";
import Lenis from "lenis";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/**
 * The landing page's motion system. One client component, mounted once.
 *
 * Everything else on this page is a server component. The sections declare
 * intent with data attributes (`data-reveal`, `data-parallax`) and this file is
 * the only thing that knows what those mean. The alternative, a motion wrapper
 * per section, drags the whole page across the server boundary and ships an
 * animation runtime six times over.
 *
 * ── Why Lenis and not native scrolling ──────────────────────────────────────
 *
 * Weight. A native wheel event moves the page in hard steps; the scroll either
 * happens or it does not. Interpolating it gives the page mass, and mass is
 * most of what separates a surface that feels expensive from one that feels
 * assembled. It is also the single most obvious thing about Linear's site that
 * cannot be reproduced with CSS.
 *
 * The numbers matter more than the fact of it. `duration` at 1.35 with an expo
 * curve is deliberately at the slow end: shorter and it reads as ordinary
 * scrolling with a bug, longer and the page feels like it is arguing with the
 * mouse. `wheelMultiplier` under 1 trades reach for control, which is the right
 * trade on a page that is read rather than skimmed.
 *
 * ── The rules ───────────────────────────────────────────────────────────────
 *
 * Reduced motion turns all of it off, not down. No Lenis loop, no ScrollTrigger
 * animations, everything visible immediately. Someone who asked the operating
 * system to stop moving things did not mean "less".
 *
 * Touch keeps native scrolling. Hijacking momentum on a phone fights a gesture
 * the platform already does better, and it is the fastest way to make a page
 * feel broken on the device most of this traffic will arrive on.
 */
export function Motion() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pending = () =>
      gsap.utils.toArray<HTMLElement>('[data-reveal="pending"]');

    // Reduced motion: show everything, wire nothing.
    if (reduced) {
      pending().forEach((el) => {
        gsap.set(el, { clearProps: "all" });
        el.setAttribute("data-reveal", "shown");
      });
      return;
    }

    gsap.registerPlugin(ScrollTrigger);

    // Coarse pointers scroll natively; only pointer-driven scrolling is smoothed.
    const smooth = window.matchMedia("(pointer: fine)").matches;
    let lenis: Lenis | null = null;

    if (smooth) {
      lenis = new Lenis({
        duration: 1.35,
        // Expo out. Long tail, so the page keeps travelling after the wheel
        // stops rather than halting under it.
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        wheelMultiplier: 0.85,
        touchMultiplier: 1.6,
      });

      // ScrollTrigger reads scroll position from the browser, which Lenis is
      // now driving. Without this hand-off every trigger fires against a stale
      // position and the reveals land in the wrong place.
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add((time) => lenis?.raf(time * 1000));
      // GSAP's lag smoothing pauses the ticker after a stutter, which stops
      // Lenis mid-scroll and reads as the page freezing.
      gsap.ticker.lagSmoothing(0);
    }

    const ctx = gsap.context(() => {
      // ── Reveals ────────────────────────────────────────────────────────────
      // Batched rather than one trigger each, so siblings entering together
      // stagger as a group instead of firing in six unrelated animations.
      ScrollTrigger.batch('[data-reveal="pending"]', {
        start: "top 88%",
        once: true,
        onEnter: (batch) => {
          gsap.to(batch, {
            opacity: 1,
            y: 0,
            duration: 1.05,
            ease: "expo.out",
            stagger: 0.075,
            overwrite: true,
            onComplete: () => {
              for (const el of batch) {
                el.setAttribute("data-reveal", "shown");
                // Hand the element back to the stylesheet. GSAP leaves inline
                // transforms behind, and a stuck `transform: translate(0,0)`
                // creates a containing block that breaks any position: fixed
                // descendant added later.
                gsap.set(el, { clearProps: "transform,opacity" });
              }
            },
          });
        },
      });

      // ── Parallax ───────────────────────────────────────────────────────────
      // Artifacts drift against the page as it moves. Small on purpose: the
      // effect should register as depth, not as the image sliding.
      for (const el of gsap.utils.toArray<HTMLElement>("[data-parallax]")) {
        const distance = Number(el.dataset.parallax) || 6;
        gsap.fromTo(
          el,
          { yPercent: distance / 2 },
          {
            yPercent: -distance / 2,
            ease: "none",
            scrollTrigger: {
              trigger: el,
              start: "top bottom",
              end: "bottom top",
              scrub: 0.6,
            },
          }
        );
      }

      // ── The hero artifact ──────────────────────────────────────────────────
      // Settles on load rather than on scroll: it is already in view, so a
      // scroll trigger would never fire and it would sit there flat.
      const hero = document.querySelector<HTMLElement>("[data-hero-artifact]");
      if (hero) {
        gsap.from(hero, {
          opacity: 0,
          y: 40,
          scale: 0.985,
          duration: 1.4,
          ease: "expo.out",
          delay: 0.15,
          clearProps: "transform",
        });
      }

      // ── The convergence ────────────────────────────────────────────────────
      // The one scrubbed animation on the page. Sources fly into the brain as
      // the section is scrolled through, which is the only way to show a
      // process rather than a before and an after. Everything else here is an
      // entrance; this one is tied to the scrollbar because the scrollbar is
      // the thing playing it.
      const converge = document.querySelector<HTMLElement>("[data-converge]");
      const core = converge?.querySelector<HTMLElement>("[data-converge-core]");
      if (converge && core) {
        const sources = gsap.utils.toArray<HTMLElement>("[data-converge-source]");

        // Where each source has to travel, measured rather than authored.
        //
        // The markup places the chips as percentages of a field whose size
        // depends on the viewport, so the distance to the centre is not a
        // number anyone can write down. Reading it off the layout means the
        // convergence lands on the Brain at every width instead of only at the
        // one the values were tuned against.
        //
        // Function-based, and paired with invalidateOnRefresh below, so a
        // resize recomputes rather than replaying stale pixels.
        const delta = (el: HTMLElement, axis: "x" | "y") => {
          const a = el.getBoundingClientRect();
          const b = core.getBoundingClientRect();
          return axis === "x"
            ? b.left + b.width / 2 - (a.left + a.width / 2)
            : b.top + b.height / 2 - (a.top + a.height / 2);
        };

        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: converge,
            start: "top 72%",
            end: "bottom 62%",
            scrub: 0.8,
            invalidateOnRefresh: true,
          },
        });

        tl.to(sources, {
          x: (_i, el: HTMLElement) => delta(el, "x"),
          y: (_i, el: HTMLElement) => delta(el, "y"),
          // Not to zero. A source that vanishes reads as deleted, and the claim
          // is that the material is still there and now reachable.
          opacity: 0.12,
          scale: 0.7,
          ease: "power2.in",
          stagger: 0.04,
        }).fromTo(
          core,
          { scale: 0.92, opacity: 0.6 },
          { scale: 1, opacity: 1, ease: "power2.out" },
          "<0.15"
        );
      }
    });

    // Fonts land after first paint and change every element's height. Without
    // this, triggers computed against the fallback metrics fire at the wrong
    // scroll offsets for the rest of the session.
    document.fonts?.ready.then(() => ScrollTrigger.refresh());

    // Belt and braces. If anything above throws before the batch attaches, the
    // page would stay permanently blank, which is a worse outcome than no
    // animation at all. Costs nothing when it is not needed.
    const failsafe = window.setTimeout(() => {
      for (const el of pending()) {
        gsap.set(el, { opacity: 1, y: 0, clearProps: "transform" });
        el.setAttribute("data-reveal", "shown");
      }
    }, 2500);

    return () => {
      window.clearTimeout(failsafe);
      ctx.revert();
      ScrollTrigger.getAll().forEach((t) => t.kill());
      lenis?.destroy();
    };
  }, []);

  return (
    <noscript>
      <style>{`[data-reveal]{opacity:1!important;transform:none!important}`}</style>
    </noscript>
  );
}
