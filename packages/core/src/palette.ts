/**
 * Course colours.
 *
 * The design system is monochrome blue, which is coherent on a page showing one
 * course and useless in a sidebar showing five: every row looks identical, so
 * finding a class means reading rather than glancing.
 *
 * Six hues, all at the saturation and lightness the existing tokens already
 * use, so the rail stays as calm as the rest of the product. They are used only
 * as a small dot and a two-pixel active edge, never as a fill. A filled row
 * would fight the aurora field behind it and turn a quiet sidebar into a
 * highlighter box.
 *
 * Derived from the course id rather than stored, so the colour is stable across
 * devices, survives a re-sync, and costs no column.
 *
 * Hashing alone collides, and not rarely: on the real corpus two of three
 * courses landed on the same hue immediately. Six buckets and five courses is
 * a birthday problem, not bad luck. So `assignCourseColors` takes the hash as
 * a preference and then resolves collisions among the courses actually on
 * screen together. A course keeps its colour unless a sibling in the same term
 * wants it too, which is the narrowest possible instability.
 */

export const COURSE_COLORS = [
  { name: "sky", dot: "#93c0fb" },
  { name: "cyan", dot: "#8fd6f7" },
  { name: "azure", dot: "#a5bdf9" },
  { name: "violet", dot: "#bda6f7" },
  { name: "teal", dot: "#8fd7d1" },
  { name: "amber", dot: "#f2c88a" },
] as const;

export type CourseColor = (typeof COURSE_COLORS)[number];

/**
 * FNV-1a, chosen because it is short, has no dependencies, and is identical in
 * every runtime. The requirement is a stable spread, not cryptographic quality.
 */
function hash(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** The colour a course would like, before collisions are resolved. */
export function courseColor(courseId: string): CourseColor {
  // A modulo of the palette length is always in range. The fallback exists to
  // satisfy noUncheckedIndexedAccess, and indexing the tuple at a literal 0 is
  // the one access the compiler can prove.
  return COURSE_COLORS[hash(courseId) % COURSE_COLORS.length] ?? COURSE_COLORS[0];
}

/**
 * Colours for a set of courses shown together, with collisions resolved.
 *
 * Each course starts from its hashed preference. If that hue is already taken
 * by an earlier course in the list, it walks forward until it finds a free
 * one, so no two rows in the same group ever share a dot. Past six courses the
 * palette is exhausted and later courses fall back to their preference, which
 * is the honest failure: a duplicate dot beats an invented seventh hue that
 * does not belong to the system.
 *
 * Pass a stable order, normally the same order the courses render in, or the
 * assignment will shuffle between loads.
 */
export function assignCourseColors(courseIds: string[]): Map<string, CourseColor> {
  const taken = new Set<string>();
  const out = new Map<string, CourseColor>();

  for (const id of courseIds) {
    const preference = courseColor(id);
    const preferred = COURSE_COLORS.findIndex((c) => c.name === preference.name);
    let chosen: CourseColor = preference;

    if (taken.size < COURSE_COLORS.length) {
      for (let step = 0; step < COURSE_COLORS.length; step++) {
        const candidate = COURSE_COLORS[(preferred + step) % COURSE_COLORS.length];
        if (candidate && !taken.has(candidate.name)) {
          chosen = candidate;
          break;
        }
      }
    }

    taken.add(chosen.name);
    out.set(id, chosen);
  }

  return out;
}
