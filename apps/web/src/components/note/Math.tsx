import katex from "katex";

/**
 * A rendered equation.
 *
 * Rendered on the server, so the client ships no maths bundle and equations
 * never pop in after paint. KaTeX emits both MathML and styled HTML from one
 * call: screen readers get the MathML, everyone else gets the visual layout.
 *
 * `throwOnError` is off deliberately. A single malformed formula in an
 * otherwise good note should degrade to visible source text, not blank the
 * whole page. The generator validates LaTeX before storing, so reaching this
 * fallback means something upstream is wrong and the raw string is the most
 * useful thing to show while finding out.
 */
export function Equation({ latex, display = true }: { latex: string; display?: boolean }) {
  const html = katex.renderToString(latex, {
    displayMode: display,
    throwOnError: false,
    strict: false,
    output: "htmlAndMathml",
  });

  if (display) {
    return <span className="eq" dangerouslySetInnerHTML={{ __html: html }} />;
  }
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
