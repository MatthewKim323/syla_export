/**
 * Provision the demo account that app reviewers sign in to.
 *
 * OpenAI's submission guidelines require "a login and password for a fully
 * featured demo account that includes sample data", and reject apps whose
 * sign-in needs an inbox the reviewer does not hold. Syla cannot hand over a
 * real student's account, and a reviewer cannot produce course data themselves:
 * doing that means installing a Chrome extension and logging in to a university
 * Canvas. So the data has to already be here, and it has to be invented.
 *
 * Everything below is fictional. Riverside University does not exist, and no
 * sentence in these courses is taken from real teaching material. That is a
 * requirement rather than a stylistic choice: the account is public to anyone
 * holding the credentials, so it must not contain another institution's
 * copyrighted slides or any real student's coursework.
 *
 * Seeds through the real endpoints rather than by writing rows. `/api/ingest`
 * is what the extension calls, so seeding through it exercises deduplication,
 * change detection, artifact creation, and chunking exactly as a real sync
 * would. Hand-written rows would produce a database state that no real sync can
 * reach, which is the kind of demo that passes review and then behaves
 * differently for the first actual user.
 *
 *   pnpm --filter web seed:demo -- --base=https://usesyla.app
 *
 * Idempotent. Running it again resets the password and re-syncs the same
 * courses, which is an update rather than a duplicate.
 */
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "../src/lib/supabase/admin";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

const BASE = arg("base") ?? process.env.BASE ?? "http://localhost:3000";
const EMAIL = arg("email") ?? "demo@usesyla.app";
const PASSWORD = arg("password") ?? process.env.DEMO_PASSWORD;

if (!PASSWORD) {
  console.error(
    "Refusing to run without a password.\n" +
      "  pnpm --filter web seed:demo -- --password='...' --base=https://usesyla.app\n\n" +
      "Not defaulted, because a demo account with a guessable password is a real\n" +
      "account with a guessable password: it holds a valid session, a device token,\n" +
      "and an MCP grant against the production database."
  );
  process.exit(1);
}

const admin = createAdminClient();
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const step = (s: string) => console.log(`\n\x1b[1m${s}\x1b[0m`);
const ok = (what: string, detail = "") =>
  console.log(`  ${green("ok")}  ${what}${detail ? dim(`  ${detail}`) : ""}`);

/** Days from now, as an ISO timestamp. Keeps the demo's deadlines always live. */
const now = Date.now();
const iso = (days: number) => new Date(now + days * 86_400_000).toISOString();

const CANVAS = "https://canvas.riverside.edu";

/**
 * Three courses, because one is not a product.
 *
 * The whole claim of `analyze_workload` and "what is due this week" is that
 * Syla sees across courses at once, and a single-course demo cannot show it.
 * Their deadlines deliberately collide in the same week so the workload tool
 * has something true to report.
 */
const COURSES = [
  {
    canvasCourseId: "riv-econ-101",
    code: "ECON 101",
    name: "Principles of Microeconomics",
    professor: "Dr Amara Osei",
    term: "Fall 2026",
    canvasUrl: `${CANVAS}/courses/101`,
    assignments: [
      {
        canvasId: "econ-ps3",
        title: "Problem Set 3: Elasticity",
        descriptionHtml:
          "<p>Answer all five questions. Show the demand schedule you used for " +
          "each calculation, and state whether demand is elastic or inelastic at " +
          "the given price.</p>",
        dueAt: iso(4),
        pointsPossible: 50,
        submissionTypes: ["online_upload"],
        htmlUrl: `${CANVAS}/courses/101/assignments/3`,
      },
      {
        canvasId: "econ-midterm",
        title: "Midterm Exam",
        descriptionHtml:
          "<p>Covers lectures 1 through 9: supply, demand, elasticity, consumer " +
          "surplus, and price controls. One page of handwritten notes permitted.</p>",
        dueAt: iso(9),
        pointsPossible: 200,
        submissionTypes: ["on_paper"],
        htmlUrl: `${CANVAS}/courses/101/assignments/4`,
      },
    ],
    announcements: [
      {
        canvasId: "econ-n1",
        title: "Midterm room change",
        bodyHtml:
          "<p>The midterm has moved from Hollis 120 to Kemper Auditorium. Same " +
          "date and time. Bring a pen; the exam is written, not multiple choice.</p>",
        author: "Dr Amara Osei",
        postedAt: iso(-2),
      },
      {
        canvasId: "econ-n2",
        title: "Extra office hours before the midterm",
        bodyHtml:
          "<p>I am adding office hours on Thursday from 2 to 4pm in Kemper 310, " +
          "on top of the usual Tuesday slot.</p>",
        author: "Dr Amara Osei",
        postedAt: iso(-5),
      },
    ],
    pages: [
      {
        canvasId: "econ-p1",
        title: "Lecture 7: Elasticity of Demand",
        bodyHtml:
          "<p>Price elasticity of demand measures how much the quantity demanded " +
          "responds to a change in price. It is calculated as the percentage " +
          "change in quantity demanded divided by the percentage change in price. " +
          "Because the two move in opposite directions the result is negative, and " +
          "by convention we discuss its absolute value.</p>" +
          "<p>Demand is called elastic when that value is greater than one, meaning " +
          "quantity responds proportionally more than price. It is inelastic when " +
          "the value is below one. Necessities such as insulin tend to be " +
          "inelastic, because buyers cannot easily go without them. Goods with " +
          "close substitutes tend to be elastic, because buyers can switch.</p>" +
          "<p>The practical consequence is about revenue. When demand is elastic, " +
          "raising the price lowers total revenue, because the drop in quantity " +
          "outweighs the higher price per unit. When demand is inelastic, raising " +
          "the price raises total revenue. This is why a firm cannot decide on a " +
          "price without first knowing the elasticity it faces.</p>",
        htmlUrl: `${CANVAS}/courses/101/pages/lecture-7`,
      },
      {
        canvasId: "econ-p2",
        title: "Syllabus and grading",
        bodyHtml:
          "<p>Your grade is 40 percent midterm, 40 percent final, and 20 percent " +
          "problem sets. The lowest problem set score is dropped. Late work loses " +
          "ten percent per day and is not accepted after four days.</p>" +
          "<p>Office hours are Tuesdays at 3pm in Kemper 310.</p>",
        htmlUrl: `${CANVAS}/courses/101/assignments/syllabus`,
      },
    ],
  },
  {
    canvasCourseId: "riv-cs-120",
    code: "CS 120",
    name: "Data Structures",
    professor: "Prof Daniel Reyes",
    term: "Fall 2026",
    canvasUrl: `${CANVAS}/courses/120`,
    assignments: [
      {
        canvasId: "cs-proj2",
        title: "Project 2: Hash Table",
        descriptionHtml:
          "<p>Implement an open-addressing hash table with linear probing. Your " +
          "table must resize when the load factor exceeds 0.7. Submit your source " +
          "and a short write-up of the collision behaviour you measured.</p>",
        dueAt: iso(6),
        pointsPossible: 100,
        submissionTypes: ["online_upload"],
        htmlUrl: `${CANVAS}/courses/120/assignments/12`,
      },
    ],
    announcements: [
      {
        canvasId: "cs-n1",
        title: "Project 2 deadline moved back three days",
        bodyHtml:
          "<p>Several people asked for more time after the lab outage on Monday. " +
          "Project 2 is now due Friday at 11:59pm instead of Tuesday.</p>",
        author: "Prof Daniel Reyes",
        postedAt: iso(-1),
      },
    ],
    pages: [
      {
        canvasId: "cs-p1",
        title: "Lecture 9: Hash Tables and Collisions",
        bodyHtml:
          "<p>A hash table stores key-value pairs in an array, using a hash " +
          "function to turn a key into an index. In the average case lookup, " +
          "insertion, and deletion are all constant time, which is what makes the " +
          "structure worth its complexity.</p>" +
          "<p>A collision happens when two different keys hash to the same index. " +
          "There are two standard families of fix. Chaining stores a linked list " +
          "at each slot, so colliding keys simply sit in the same bucket. Open " +
          "addressing keeps everything in the array and searches for another slot: " +
          "linear probing checks the next index, quadratic probing checks " +
          "increasing offsets, and double hashing uses a second hash function to " +
          "decide the step.</p>" +
          "<p>The load factor is the number of stored entries divided by the number " +
          "of slots. As it approaches one, open addressing degrades badly, because " +
          "probes have to walk long runs of occupied slots. This is why a table " +
          "resizes and rehashes before it fills, usually somewhere around 0.7.</p>",
        htmlUrl: `${CANVAS}/courses/120/pages/lecture-9`,
      },
    ],
  },
  {
    canvasCourseId: "riv-hist-210",
    code: "HIST 210",
    name: "Modern European History",
    professor: "Dr Ines Halvorsen",
    term: "Fall 2026",
    canvasUrl: `${CANVAS}/courses/210`,
    assignments: [
      {
        canvasId: "hist-essay2",
        title: "Essay 2: Causes of the 1848 Revolutions",
        descriptionHtml:
          "<p>2000 words. Argue a thesis about why the 1848 revolutions spread so " +
          "quickly and why most of them failed within a year. Use at least four " +
          "sources from the reading list. Chicago footnotes.</p>",
        dueAt: iso(5),
        pointsPossible: 100,
        submissionTypes: ["online_text_entry"],
        htmlUrl: `${CANVAS}/courses/210/assignments/7`,
      },
    ],
    announcements: [
      {
        canvasId: "hist-n1",
        title: "Essay 2 rubric posted",
        bodyHtml:
          "<p>The rubric is now on the assignment page. Half the marks are for the " +
          "argument, a quarter for use of evidence, and a quarter for structure and " +
          "citation. A summary of events with no thesis cannot pass.</p>",
        author: "Dr Ines Halvorsen",
        postedAt: iso(-3),
      },
    ],
    pages: [
      {
        canvasId: "hist-p1",
        title: "Lecture 5: The Revolutions of 1848",
        bodyHtml:
          "<p>The revolutions of 1848 began in Sicily in January and reached Paris " +
          "in February, and within months there were risings across the German and " +
          "Italian states and the Austrian Empire. Three pressures overlapped: a " +
          "food crisis after the harvest failures of the mid-1840s, a liberal " +
          "middle class demanding constitutions and press freedom, and nationalist " +
          "movements seeking unification or independence.</p>" +
          "<p>Most of the revolutions were reversed within eighteen months. The " +
          "usual explanation is that the coalitions were incompatible: liberals " +
          "wanted constitutional order and property protections, while urban " +
          "workers wanted economic guarantees, and once the liberals feared the " +
          "workers more than they feared the old regimes the alliance broke. The " +
          "armies, which had largely stayed loyal, then did the rest.</p>",
        htmlUrl: `${CANVAS}/courses/210/pages/lecture-5`,
      },
    ],
  },
];

async function main() {
  console.log(dim(`  target ${BASE}`));
  console.log(dim(`  account ${EMAIL}`));

  // --- 1. admission -------------------------------------------------------
  //
  // Before the auth user, not after. `enforce_user_allowlist` runs on insert of
  // public.users and reads allowed_emails to decide access_status, and the auth
  // bridge trigger inserts that row the instant the auth user is created. Do
  // this in the other order and the demo account lands as `pending`, which is
  // the state that shows a reviewer a holding page instead of a product.
  step("1. Admission");
  await admin.from("allowed_emails").upsert({ email: EMAIL, note: "app review demo" }, { onConflict: "email" });
  ok("on the allowlist");

  // --- 2. the account -----------------------------------------------------
  step("2. Account");
  // Looked up through public.users rather than auth.admin.listUsers, which
  // pages at fifty. Once Syla has more than fifty accounts a paged scan silently
  // fails to find the demo one, and the branch below then tries to create an
  // account that already exists.
  const { data: priorUser } = await admin
    .from("users")
    .select("auth_user_id")
    .ilike("email", EMAIL)
    .maybeSingle();
  const priorAuthId = priorUser?.auth_user_id as string | null | undefined;

  let authUserId: string;
  if (priorAuthId) {
    const { error } = await admin.auth.admin.updateUserById(priorAuthId, {
      password: PASSWORD,
      email_confirm: true,
    });
    if (error) throw new Error(`could not reset the demo password: ${error.message}`);
    authUserId = priorAuthId;
    ok("password reset on the existing account", dim(authUserId));
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: EMAIL,
      password: PASSWORD,
      // Without this the account is unconfirmed and sign-in bounces to a
      // verification email, which is the exact "additional login step" the
      // guidelines reject.
      email_confirm: true,
    });
    if (error) throw new Error(`could not create the demo account: ${error.message}`);
    authUserId = data.user!.id;
    ok("account created", dim(authUserId));
  }

  const { data: user, error: userErr } = await admin
    .from("users")
    .select("id, access_status")
    .eq("auth_user_id", authUserId)
    .single();
  if (userErr || !user) throw new Error(`auth bridge did not produce a users row: ${userErr?.message}`);
  const userId = user.id as string;

  if (user.access_status !== "approved") {
    throw new Error(
      `demo account is '${user.access_status}', not approved. The allowlist trigger did not fire.`
    );
  }
  ok("approved", dim(`access_status=${user.access_status}`));

  // Pro, because the free tier caps active courses and the demo is three.
  await admin
    .from("users")
    .update({ tier: "pro", institution: "Riverside University", canvas_base_url: CANVAS })
    .eq("id", userId);
  ok("on the Pro tier with a school set");

  // --- 3. a device --------------------------------------------------------
  //
  // Ingest authenticates by device token, the same as a real extension. Reusing
  // one label means re-running does not litter the account with dead browsers
  // in the connections list.
  step("3. Device");
  const deviceToken = `syla_dev_${randomBytes(32).toString("hex")}`;
  await admin.from("devices").delete().eq("user_id", userId).eq("label", "Demo seed");
  const { error: deviceErr } = await admin
    .from("devices")
    .insert({ user_id: userId, token_hash: sha(deviceToken), label: "Demo seed" });
  if (deviceErr) throw new Error(`could not register the seed device: ${deviceErr.message}`);
  ok("seed device registered");

  // --- 4. the courses -----------------------------------------------------
  step("4. Courses");
  for (const course of COURSES) {
    const payload = {
      schemaVersion: 1 as const,
      canvasBaseUrl: CANVAS,
      collectedAt: new Date().toISOString(),
      course: {
        canvasCourseId: course.canvasCourseId,
        code: course.code,
        name: course.name,
        professor: course.professor,
        term: course.term,
        canvasUrl: course.canvasUrl,
      },
      assignments: course.assignments.map((a) => ({
        canvasId: a.canvasId,
        title: a.title,
        descriptionHtml: a.descriptionHtml,
        dueAt: a.dueAt,
        unlockAt: null,
        lockAt: null,
        pointsPossible: a.pointsPossible,
        submissionTypes: a.submissionTypes,
        htmlUrl: a.htmlUrl,
        workflowState: "published",
        submittedAt: null,
        score: null,
        grade: null,
        rubric: null,
        updatedAtSource: iso(-7),
      })),
      announcements: course.announcements.map((n) => ({
        canvasId: n.canvasId,
        title: n.title,
        bodyHtml: n.bodyHtml,
        author: n.author,
        postedAt: n.postedAt,
        htmlUrl: null,
      })),
      files: [],
      pages: course.pages.map((p) => ({
        canvasId: p.canvasId,
        title: p.title,
        bodyHtml: p.bodyHtml,
        htmlUrl: p.htmlUrl,
        updatedAtSource: iso(-7),
      })),
      warnings: [],
    };

    const response = await fetch(`${BASE}/api/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${deviceToken}` },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        `ingest rejected ${course.code}: HTTP ${response.status} ${JSON.stringify(body).slice(0, 200)}`
      );
    }
    ok(`${course.code} ingested`, dim(`${course.assignments.length} assignments, ${course.pages.length} pages`));
  }

  // --- 5. make it searchable ----------------------------------------------
  //
  // Until this runs the account has courses and deadlines but no retrievable
  // material, so `search` returns nothing and the product looks empty in
  // exactly the tool the reviewer is most likely to try.
  step("5. Chunking and embedding");
  let embedded = 0;
  for (let pass = 0; pass < 25; pass++) {
    const run = await fetch(`${BASE}/api/embed/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${deviceToken}` },
    });
    const body = await run.json().catch(() => ({}));
    if (!run.ok) throw new Error(`embed run failed: HTTP ${run.status} ${JSON.stringify(body).slice(0, 200)}`);
    embedded += body.embedded ?? 0;
    if (!body.remaining) break;
    if (!body.embedded && !body.chunksCreated) break;
  }

  const { count: chunks } = await admin
    .from("chunks")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .not("embedding", "is", null);

  if (!chunks) throw new Error("no embedded chunks: the demo account would answer nothing");
  ok("material embedded", dim(`${chunks} chunks, ${embedded} this run`));

  console.log(`\n${green("Demo account ready.")}`);
  console.log(`  ${BASE}/login  ->  "Use email instead"  ->  "Use a password instead"`);
  console.log(`  ${EMAIL}`);
  console.log(dim("  Password as supplied. Hand these to the reviewer, not to anyone else.\n"));
}

main().catch((error) => {
  console.error(`\n\x1b[31mFAILED\x1b[0m  ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
});
