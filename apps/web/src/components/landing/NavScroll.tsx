"use client";

import { useEffect } from "react";

/**
 * Sets `data-scrolled` on the nav pill.
 *
 * All of the visual work is in CSS (`.navbar-pill` in globals.css). This exists
 * only to say whether the page has moved, which is the one thing a stylesheet
 * cannot answer.
 *
 * Deliberately its own component rather than folded into `Motion`. Motion
 * returns early under `prefers-reduced-motion` and does not run at all without
 * JavaScript-driven scrolling, and a nav that keeps a transparent background
 * over scrolled content is unreadable, not just unanimated. This is not
 * decoration, so it cannot share that fate.
 *
 * A plain `scroll` listener rather than a Lenis subscription, for the same
 * reason: Lenis drives the real scroll position, so this works whether Lenis is
 * running, disabled for reduced motion, or absent on a touch device.
 */
export function NavScroll() {
  useEffect(() => {
    const pill = document.querySelector<HTMLElement>("[data-navbar-pill]");
    if (!pill) return;

    // Small. The bar should commit the moment the page moves at all, because a
    // threshold large enough to notice reads as the nav lagging behind.
    const THRESHOLD = 12;
    let last: boolean | null = null;

    const update = () => {
      const scrolled = window.scrollY > THRESHOLD;
      // Only touch the DOM on a real change. This fires on every scroll frame,
      // and writing the same attribute sixty times a second invalidates style
      // for no reason.
      if (scrolled === last) return;
      last = scrolled;
      pill.setAttribute("data-scrolled", String(scrolled));
    };

    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return null;
}
