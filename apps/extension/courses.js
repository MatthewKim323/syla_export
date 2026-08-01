/**
 * Lightweight course listing.
 *
 * Runs before the full collector so the student can choose what to connect.
 * Canvas leaves concluded courses in `enrollment_state=active` indefinitely, so
 * a student with four years of history sees every class they have ever taken.
 * Syncing all of them would blow through plan limits and fill a semester
 * dashboard with courses from 2023.
 *
 * This only reads the course list, which is one cheap request.
 */

(() => {
  async function listCourses() {
    const result = { origin: location.origin, user: null, courses: [], errors: [] };

    try {
      const res = await fetch(`${location.origin}/api/v1/users/self`, {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        result.errors.push(
          res.status === 401
            ? "Not signed in to Canvas on this tab."
            : `users/self returned HTTP ${res.status}.`
        );
        return result;
      }
      const me = await res.json();
      result.user = { id: String(me.id), name: me.name ?? null };
    } catch (e) {
      result.errors.push(`Not a Canvas host, or it is unreachable: ${e.message}`);
      return result;
    }

    let raw = [];
    try {
      const res = await fetch(
        `${location.origin}/api/v1/courses` +
          `?enrollment_state=active&per_page=100&include[]=teachers&include[]=term`,
        { credentials: "include", headers: { Accept: "application/json" } }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      raw = await res.json();
    } catch (e) {
      result.errors.push(`Could not list courses: ${e.message}`);
      return result;
    }

    const now = Date.now();

    result.courses = raw
      .filter((c) => c && !c.access_restricted_by_date)
      .map((c) => {
        const termEnd = c.term?.end_at ? Date.parse(c.term.end_at) : null;
        const termStart = c.term?.start_at ? Date.parse(c.term.start_at) : null;
        return {
          id: String(c.id),
          code: c.course_code ?? null,
          name: c.name ?? null,
          professor: c.teachers?.[0]?.display_name ?? null,
          term: c.term?.name ?? null,
          termId: c.enrollment_term_id ?? 0,
          // A term that has already ended is the clearest signal a course is
          // history. Many schools leave end_at unset, hence the fallbacks below.
          ended: termEnd !== null && termEnd < now,
          notStarted: termStart !== null && termStart > now,
        };
      })
      // Newest term first, then newest course. Canvas ids increase over time,
      // so this ranks sensibly even when a school never populates term dates.
      .sort((a, b) => b.termId - a.termId || Number(b.id) - Number(a.id));

    return result;
  }

  return listCourses();
})();
