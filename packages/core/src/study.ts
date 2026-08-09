/**
 * What a student keeps returning to.
 *
 * The governing rule of this file: observations, never verdicts.
 *
 * Syla can see what was asked, when, and whether the student's own materials
 * answered it. It cannot see their answer, their grade, or their understanding.
 * So "returned to elasticity on four separate days" is sayable and
 * "struggles with elasticity" is not, even though the second is what a product
 * pitch would want to claim. The first is a fact the student can check; the
 * second is a judgement about a person inferred from evidence that cannot
 * support it, and being wrong about it is worse than saying nothing.
 *
 * Two signals come out of this honestly, and they are the useful ones anyway:
 *
 *   Recurring focus. A cluster of semantically close questions spread over
 *   several distinct days. Distinct days is the load-bearing part. Five
 *   questions in one sitting is one study session; five questions across five
 *   days means the earlier answers did not settle it, and an assistant that
 *   knows that should stop restating the definition.
 *
 *   Gaps. Questions where retrieval found little or nothing. That is either a
 *   topic the course has not posted or one Syla failed to index, and both are
 *   worth saying out loud rather than answering around.
 *
 * Everything decays. A difficulty from six weeks ago is history, and treating
 * it as current is how a memory feature starts describing someone who no longer
 * exists.
 */

/** One recorded question. */
export interface StudySignal {
  courseId: string | null;
  courseCode: string | null;
  query: string;
  /** The query embedding retrieval already computed. Null if the provider was down. */
  embedding: number[] | null;
  resultCount: number;
  /** Best true cosine before boosts. */
  topScore: number | null;
  occurredAt: string;
}

export interface StudyFocus {
  /** The most central phrasing in the cluster, not the first or the longest. */
  label: string;
  /** Other ways they asked the same thing, most recent first. */
  variants: string[];
  courseCode: string | null;
  /** Distinct days. The number that separates a study session from a sticking point. */
  occasions: number;
  questions: number;
  firstAt: string;
  lastAt: string;
  /** Recency-decayed weight. Comparable within a profile, not across students. */
  weight: number;
  /** Their materials did not answer most of these. */
  unanswered: boolean;
  /** A sentence safe to hand to an assistant verbatim. */
  summary: string;
}

export interface CourseAttention {
  courseCode: string;
  questions: number;
  /** Share of all questions in the window. */
  share: number;
}

export interface StudyProfile {
  focuses: StudyFocus[];
  /** Focuses their own materials did not answer. A subset of focuses. */
  gaps: StudyFocus[];
  byCourse: CourseAttention[];
  totalQuestions: number;
  /** Distinct days with any activity. */
  activeDays: number;
  since: string | null;
  /** One line, or null when there is genuinely nothing to say. */
  headline: string | null;
}

/**
 * Cosine above which two questions are the same question.
 *
 * Tuned against real student phrasings on text-embedding-3-large: "what is
 * price elasticity" and "how do you calculate elasticity of demand" land around
 * 0.78, while "elasticity" and "consumer surplus" sit near 0.55. Set too low
 * this merges a whole course into one blob and reports a focus of "economics",
 * which is true and worthless.
 */
const SIMILARITY = 0.72;

/** Attention halves every fortnight. Roughly the span of one topic in a quarter. */
const HALF_LIFE_DAYS = 14;

/**
 * Distinct days before a cluster is a focus rather than a session.
 *
 * The whole signal is that they came back. One day is not coming back.
 */
const MIN_OCCASIONS = 2;

/**
 * Top cosine below which the corpus did not really answer.
 *
 * Deliberately the same number as retrieval's PASSAGE_FLOOR: a passage not good
 * enough to show is not good enough to count as an answer either.
 */
const WEAK_ANSWER = 0.4;

/** Beyond this a signal is history and stops shaping the profile. */
const WINDOW_DAYS = 60;

const DAY_MS = 86_400_000;

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length && i < b.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

/** Local calendar day, so "twice today" is never counted as two occasions. */
function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function decay(occurredAt: string, now: number): number {
  const ageDays = Math.max(0, (now - Date.parse(occurredAt)) / DAY_MS);
  return Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
}

function answered(s: StudySignal): boolean {
  if (!s.resultCount) return false;
  return s.topScore === null ? true : s.topScore >= WEAK_ANSWER;
}

/**
 * Greedy single-link clustering over query embeddings.
 *
 * Greedy rather than proper agglomerative because the input is a few hundred
 * questions at most and the quality difference at that size is not observable,
 * while the failure mode of a clever clustering nobody can debug is permanent.
 * Signals without an embedding stand alone: they still count toward attention,
 * they just cannot join a cluster.
 */
interface Group {
  centroid: number[] | null;
  courseCode: string | null;
  members: StudySignal[];
}

function cluster(signals: StudySignal[]): StudySignal[][] {
  const groups: Group[] = [];

  for (const s of signals) {
    const vec = s.embedding;
    if (!vec) {
      groups.push({ centroid: null, courseCode: s.courseCode, members: [s] });
      continue;
    }

    let best: Group | null = null;
    let bestSim = SIMILARITY;
    for (const g of groups) {
      const centroid = g.centroid;
      if (!centroid) continue;
      // Questions about different courses are different questions even when the
      // words match. "What is on the midterm" is not one topic.
      if (g.courseCode !== s.courseCode) continue;
      const sim = cosine(centroid, vec);
      if (sim >= bestSim) {
        bestSim = sim;
        best = g;
      }
    }

    if (!best) {
      groups.push({ centroid: [...vec], courseCode: s.courseCode, members: [s] });
      continue;
    }

    // Running mean, so the centroid tracks the group rather than its first member.
    const centroid = best.centroid ?? [];
    const n = best.members.length;
    for (let i = 0; i < centroid.length; i++) {
      centroid[i] = ((centroid[i] ?? 0) * n + (vec[i] ?? 0)) / (n + 1);
    }
    best.members.push(s);
  }

  return groups.map((g) => g.members);
}

/** The member closest to everyone else. Reads better than the first or longest. */
function central(members: StudySignal[]): StudySignal {
  const first = members[0];
  const withVec = members.filter(
    (m): m is StudySignal & { embedding: number[] } => m.embedding !== null
  );
  const head = withVec[0];
  if (!head) return first as StudySignal;

  let best = head;
  let bestScore = -Infinity;
  for (const a of withVec) {
    let sum = 0;
    for (const b of withVec) if (a !== b) sum += cosine(a.embedding, b.embedding);
    if (sum > bestScore) {
      bestScore = sum;
      best = a;
    }
  }
  return best;
}

/**
 * A count and its noun, agreeing.
 *
 * Exported because plan limits are interpolated into product copy and one of
 * them is 1: the free tier's course ceiling rendered as "1 classes, synced
 * twice a day" on the pricing table. Writing the plural by hand is fine right
 * up until a limit changes to one, which is exactly when nobody is looking.
 */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function describe(f: Omit<StudyFocus, "summary">): string {
  const where = f.courseCode ? ` in ${f.courseCode}` : "";
  const span = `on ${plural(f.occasions, "separate day")} (${plural(f.questions, "question")})`;
  if (f.unanswered) {
    return `Asked about "${f.label}"${where} ${span}, and their materials did not cover it.`;
  }
  return `Came back to "${f.label}"${where} ${span}.`;
}

/**
 * Build a profile from raw signals.
 *
 * Pure: no clock, no I/O. `now` is passed so tests can place a student in time.
 */
export function summarizeStudy(signals: StudySignal[], now: number = Date.now()): StudyProfile {
  const recent = signals
    .filter((s) => now - Date.parse(s.occurredAt) <= WINDOW_DAYS * DAY_MS)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  const empty: StudyProfile = {
    focuses: [],
    gaps: [],
    byCourse: [],
    totalQuestions: 0,
    activeDays: 0,
    since: null,
    headline: null,
  };
  if (!recent.length) return empty;

  const days = new Set(recent.map((s) => dayKey(s.occurredAt)));

  const courseCounts = new Map<string, number>();
  for (const s of recent) {
    if (!s.courseCode) continue;
    courseCounts.set(s.courseCode, (courseCounts.get(s.courseCode) ?? 0) + 1);
  }
  const byCourse: CourseAttention[] = [...courseCounts.entries()]
    .map(([courseCode, questions]) => ({
      courseCode,
      questions,
      share: Number((questions / recent.length).toFixed(3)),
    }))
    .sort((a, b) => b.questions - a.questions);

  const focuses: StudyFocus[] = [];
  for (const members of cluster(recent)) {
    const occasionDays = new Set(members.map((m) => dayKey(m.occurredAt)));
    if (occasionDays.size < MIN_OCCASIONS) continue;

    const head = central(members);
    // Sorted input guarantees both exist; naming them keeps the checker happy
    // without an assertion that would outlive the guarantee.
    const oldest = members[0] ?? head;
    const unansweredCount = members.filter((m) => !answered(m)).length;
    const ordered = [...members].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const newest = ordered[0] ?? head;

    const base = {
      label: head.query,
      variants: [
        ...new Set(ordered.map((m) => m.query).filter((q) => q !== head.query)),
      ].slice(0, 4),
      courseCode: head.courseCode,
      occasions: occasionDays.size,
      questions: members.length,
      firstAt: oldest.occurredAt,
      lastAt: newest.occurredAt,
      weight: Number(
        members.reduce((sum, m) => sum + decay(m.occurredAt, now), 0).toFixed(4)
      ),
      unanswered: unansweredCount * 2 >= members.length,
    };
    focuses.push({ ...base, summary: describe(base) });
  }

  focuses.sort((a, b) => b.weight - a.weight);
  const gaps = focuses.filter((f) => f.unanswered);

  return {
    focuses,
    gaps,
    byCourse,
    totalQuestions: recent.length,
    activeDays: days.size,
    since: recent[0]?.occurredAt ?? null,
    headline: headlineFor(focuses, gaps, byCourse),
  };
}

function headlineFor(
  focuses: StudyFocus[],
  gaps: StudyFocus[],
  byCourse: CourseAttention[]
): string | null {
  // A gap is the most actionable thing we can say, so it leads when there is one.
  const g = gaps[0];
  if (g) {
    return `${plural(g.occasions, "day")} on "${g.label}"${
      g.courseCode ? ` in ${g.courseCode}` : ""
    } without a good answer in their materials.`;
  }
  const f = focuses[0];
  if (f) {
    return `Working mostly on "${f.label}"${f.courseCode ? ` in ${f.courseCode}` : ""}.`;
  }
  // No cluster survived, which is normal early on. Say the honest thing rather
  // than inventing a pattern out of three questions.
  const top = byCourse[0];
  if (top) {
    return `Mostly ${top.courseCode} so far, with no repeated topic yet.`;
  }
  return null;
}
