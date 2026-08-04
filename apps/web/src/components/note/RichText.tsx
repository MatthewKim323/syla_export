/**
 * Inline emphasis, and nothing else.
 *
 * Notes carry `**bold**` on the term being defined so the eye lands on it while
 * scanning. That is the only markup the format has, and it stays that way
 * deliberately: pulling in a markdown pipeline to render one delimiter buys a
 * parser, a sanitiser, and a class of injection bug, in exchange for a feature
 * nobody asked for.
 *
 * Split rather than dangerouslySetInnerHTML, so model output is never treated
 * as markup. Course material is untrusted input by policy (docs/AUDIT.md §2.4)
 * and a note is derived from it.
 */
export function RichText({ children }: { children: string }) {
  const parts = children.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
          <strong key={i} className="font-semibold text-ink">
            {part.slice(2, -2)}
          </strong>
        ) : (
          part
        )
      )}
    </>
  );
}
