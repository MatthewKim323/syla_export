/**
 * Scroll reveal, as a server component.
 *
 * Emits nothing but a `data-reveal` attribute. The behaviour lives entirely in
 * `Motion`, which is mounted once per page and finds these elements itself.
 *
 * That split is the point: the obvious version makes every revealing section a
 * client component, which drags the whole landing page across the server
 * boundary in order to move things twenty pixels. This way the page stays
 * server-rendered and the animation runtime is paid for once.
 *
 * Reveal sections, not paragraphs. A page where every line arrives separately
 * cannot be skimmed, and someone deciding whether to care about Syla is
 * skimming.
 */
export function Reveal({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-reveal="pending" className={className}>
      {children}
    </div>
  );
}
