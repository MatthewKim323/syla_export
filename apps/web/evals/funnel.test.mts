/**
 * Attribution, before anyone spends money on it.
 *
 * The funnel exists to answer one question: which creator produced subscribers.
 * Every way of getting that wrong is quiet. A ref that is silently mangled
 * attributes revenue to a campaign that does not exist; last-touch attribution
 * hands the credit to a retargeting ad; counting a re-render as a visit inflates
 * the denominator that a payment decision divides by.
 *
 * None of those throw. All of them produce a plausible number. So the rules are
 * pinned here rather than trusted.
 *
 * Offline: everything below is a pure function over a query string or a set of
 * counts. The database half is covered by evals/funnel.integration.mts.
 */
import {
  attributionFrom,
  cleanRef,
  cleanUtm,
  funnelRates,
  revenuePerVisitor,
  FUNNEL_STEPS,
} from "@syla/core";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

console.log("\nAttribution");

// --- creator codes --------------------------------------------------------
{
  check("an ordinary code passes", cleanRef("berkeley_jasmine") === "berkeley_jasmine");
  // Case folding matters more than it looks: a creator whose link is shared
  // with different capitalisation becomes two half-sized cohorts, and neither
  // looks worth paying for.
  check("case is folded, so one creator is one cohort", cleanRef("Berkeley_Jasmine") === "berkeley_jasmine");
  check("surrounding space is ignored", cleanRef("  ucla_sam  ") === "ucla_sam");
  check("hyphens are allowed", cleanRef("ucla-sam-2") === "ucla-sam-2");

  /*
   * Rejected rather than sanitised, and that is the important half.
   *
   * This value arrives from a query string a stranger controls and ends up in a
   * `group by`. Coercing `../../etc` into `etc` would invent a creator; coercing
   * it to empty would file real revenue under "(direct)". Returning undefined
   * says plainly that this is not a creator.
   */
  for (const bad of ["", "   ", "a".repeat(65), "_leading", "-leading", "has space", "semi;colon", "../traversal", "<script>"]) {
    check(`rejected rather than mangled: ${JSON.stringify(bad).slice(0, 20)}`, cleanRef(bad) === undefined);
  }
  check("a non-string is rejected", cleanRef(42) === undefined && cleanRef(null) === undefined);
}

// --- utm ------------------------------------------------------------------
{
  check("utm allows the punctuation campaigns actually use", cleanUtm("back-to-school.2026") === "back-to-school.2026");
  check("and still rejects a semicolon", cleanUtm("a;b") === undefined);
}

// --- what counts as attributed --------------------------------------------
{
  const withRef = attributionFrom(new URLSearchParams("ref=berkeley_jasmine"), "/");
  check("a ref is attribution", withRef?.ref === "berkeley_jasmine");
  check("and the landing path rides along", withRef?.landingPath === "/");

  const utmOnly = attributionFrom(new URLSearchParams("utm_source=tiktok&utm_campaign=launch"), "/");
  check("utm alone is attribution", utmOnly?.utmSource === "tiktok" && utmOnly?.utmCampaign === "launch");

  /*
   * The case that decides whether the numbers mean anything.
   *
   * A visit with no source is a direct visit. If a landing path alone counted
   * as attribution, every organic arrival would be filed under whichever field
   * happened to be checked first, and the campaign table would slowly fill with
   * traffic nobody bought.
   */
  check("a bare visit is not attribution", attributionFrom(new URLSearchParams(""), "/") === null);
  check(
    "and neither is a mangled ref, which must not become a campaign",
    attributionFrom(new URLSearchParams("ref=<script>"), "/") === null
  );
}

// --- rates ----------------------------------------------------------------
{
  const rates = funnelRates({
    visitors: 1000,
    signups: 300,
    synced: 210,
    connected: 120,
    activated: 30,
    subscribed: 12,
  });
  check("visitor to signup", Math.round(rates.visitorToSignup * 100) === 30);
  check("signup to synced", Math.round(rates.signupToSynced * 100) === 70);
  // The number that says whether the problem is marketing or product.
  check("connected to activated", Math.round(rates.connectedToActivated * 100) === 25);
  check("visitor to paid", Math.round(rates.visitorToPaid * 1000) === 12);

  // Division by zero is the normal state on day one, when the honest answer to
  // every rate is "nothing has happened yet" rather than NaN on a dashboard.
  const empty = funnelRates({ visitors: 0, signups: 0, synced: 0, connected: 0, activated: 0, subscribed: 0 });
  check(
    "an empty funnel is all zeroes, never NaN",
    Object.values(empty).every((v) => v === 0)
  );
}

// --- revenue per visitor --------------------------------------------------
{
  check(
    "ten subscribers from a thousand visitors at $7.99",
    revenuePerVisitor({ visitors: 1000, subscribed: 10 }, 799) === 0.0799
  );
  /*
   * Null, not zero, and this is a judgement about people rather than maths.
   *
   * Zero reads as "this creator failed". Null reads as "not enough has happened
   * to say". At the volumes a first cohort produces those lead to opposite
   * decisions about somebody's contract, and only one of them is honest.
   */
  check("nobody has subscribed yet is null, not zero", revenuePerVisitor({ visitors: 500, subscribed: 0 }, 799) === null);
  check("and no visitors is null too", revenuePerVisitor({ visitors: 0, subscribed: 0 }, 799) === null);
}

// --- the vocabulary -------------------------------------------------------
{
  // The funnel is an ordered story. A step list that loses its order stops
  // being a funnel and becomes a bag of counters.
  check("activation sits after connecting an assistant", FUNNEL_STEPS.indexOf("activated") > FUNNEL_STEPS.indexOf("assistant_connected"));
  check("and before paying", FUNNEL_STEPS.indexOf("activated") < FUNNEL_STEPS.indexOf("subscription_created"));
  check("landing is first", FUNNEL_STEPS[0] === "landing_view");
  check("every step name is unique", new Set(FUNNEL_STEPS).size === FUNNEL_STEPS.length);
  // Nothing here may describe what somebody asked or read. The moment a step is
  // named after content, this system becomes something the privacy policy has
  // to apologise for.
  check(
    "no step name refers to content",
    !FUNNEL_STEPS.some((s) => /query|question|document|file|content|read/.test(s))
  );
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
