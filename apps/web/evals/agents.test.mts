/**
 * Scopes and cursors, without a database.
 *
 * The DB-backed suite (`eval:agents`) proves tokens mint, resolve and revoke.
 * This one proves the two pure pieces underneath them, and it runs in CI where
 * that one cannot: what a scope string grants, and whether a cursor an agent
 * stored last month still means what it meant when it was issued.
 *
 * Both are wire formats. Both are held by software we do not control. Getting
 * either wrong fails silently and in the worst direction: a scope that grants
 * more than it says, or a cursor that quietly replays or skips.
 *
 *   pnpm --filter web eval:agents-offline
 */
import {
  SCOPES,
  SCOPE_LABELS,
  LEGACY_SCOPE,
  TOOL_SCOPES,
  parseScopes,
  serializeScopes,
  toolAllowed,
  encodeCursor,
  decodeCursor,
  type Scope,
} from "@syla/core";

let failures = 0;
const check = (what: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  ${detail}` : ""}`);
};

console.log("\nScopes");
{
  check("there are four, and they are stable", SCOPES.length === 4, SCOPES.join(" "));

  /*
   * Every scope is shown to a student in a checkbox list before they grant it.
   * One without a label renders as a raw identifier like `materials:read`,
   * which is not a question anybody can answer honestly.
   */
  check(
    "every scope has words a student can read",
    SCOPES.every((s) => SCOPE_LABELS[s]?.title && SCOPE_LABELS[s]?.detail)
  );

  check("parsing is order-insensitive", parseScopes("changes:read academic:read").size === 2);
  check("repeats collapse", parseScopes("academic:read academic:read").size === 1);
  check("extra whitespace is not fatal", parseScopes("  academic:read   files:read ").size === 2);
  check("nonsense is dropped, never thrown", parseScopes("academic:read bogus").size === 1);
  check("an empty grant is empty", parseScopes("").size === 0);
  check("null-ish input is empty, not everything", parseScopes(null as never).size === 0);

  /*
   * The compatibility rule that means nobody has to reconnect ChatGPT. Every
   * OAuth grant issued before scopes existed carries the single scope `read`,
   * and those rows were deliberately not migrated: the meaning is resolved at
   * read time instead.
   */
  const legacy = parseScopes(LEGACY_SCOPE);
  check("the legacy grant still means everything", legacy.size === SCOPES.length);
  check("including whole documents", toolAllowed("fetch", legacy));

  // Round trip, and stable ordering so two identical grants are byte-identical
  // in the database and comparable without parsing.
  const a = serializeScopes(["files:read", "academic:read"] as Scope[]);
  const b = serializeScopes(["academic:read", "files:read"] as Scope[]);
  check("serialising is deterministic", a === b, a);
  check("and round-trips", parseScopes(serializeScopes([...SCOPES])).size === SCOPES.length);
}

console.log("\nTool authorisation");
{
  const everything = parseScopes(LEGACY_SCOPE);
  const readOnlyAcademic = parseScopes("academic:read");

  check("every shipped tool is classified", Object.keys(TOOL_SCOPES).length >= 13, `${Object.keys(TOOL_SCOPES).length}`);

  /*
   * Default deny, stated as a test because it is the property that makes the
   * next person's mistake safe. Adding a tool and forgetting to classify it
   * breaks that tool loudly; the alternative exposes it silently.
   */
  check("an unclassified tool is refused even with the widest grant", !toolAllowed("some_future_tool", everything));
  check("and refused with no grant at all", !toolAllowed("list_courses", new Set()));

  // The distinction the split exists for: seeing that a reading was assigned
  // is not the same permission as opening it.
  check("academic:read sees assignments", toolAllowed("get_upcoming_assignments", readOnlyAcademic));
  check("but cannot search materials", !toolAllowed("search_course_materials", readOnlyAcademic));
  check("and cannot open a document", !toolAllowed("fetch", readOnlyAcademic));

  check(
    "every classified tool is reachable by some real scope",
    Object.keys(TOOL_SCOPES).every((t) => toolAllowed(t, everything))
  );
}

console.log("\nCursors");
{
  const at = new Date("2026-03-14T15:09:26.535Z");
  const cursor = encodeCursor(at);

  check("a cursor is opaque, not a readable date", !cursor.includes("2026"), cursor);
  check(
    "and URL-safe, because it travels in JSON and query strings",
    /^[A-Za-z0-9_-]+$/.test(cursor)
  );

  /*
   * Millisecond exactness is the whole contract. `changes_since` resumes with
   * `detected_at > cursor`, so a cursor that loses precision either replays the
   * last event on every poll or skips one that shares its second.
   */
  const back = decodeCursor(cursor);
  check("it round-trips exactly", back?.getTime() === at.getTime(), back?.toISOString());

  check("garbage decodes to null", decodeCursor("not-a-cursor") === null);
  check("empty decodes to null", decodeCursor("") === null);
  check("a non-string decodes to null", decodeCursor(42) === null);
  check("undefined decodes to null", decodeCursor(undefined) === null);

  /*
   * A value from a format we have not written yet must be refused, not
   * misread. If a `v2:` cursor were parsed as a date it would come back
   * invalid, or worse, epoch, and the agent holding it would re-read the
   * student's entire history on every single poll.
   */
  const future = btoa("v2:whatever").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  check("a future cursor format is refused, not misread", decodeCursor(future) === null);

  // Well-formed base64url that decodes to something that is simply not ours.
  check("an unrelated base64 value is refused", decodeCursor(btoa("hello").replace(/=+$/, "")) === null);

  // The epoch case, stated explicitly: it is a legitimate instant and must
  // survive, since `null` means "fall back to the last day" to every caller.
  const epoch = new Date(0);
  check("the epoch survives the round trip", decodeCursor(encodeCursor(epoch))?.getTime() === 0);
}

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll checks passed\n");
process.exit(failures ? 1 : 0);
