/**
 * A branch label ("True", "False") centred on a point of an edge, in a thin pill so it stays
 * readable over the line. Render it inside `EdgeLabelRenderer`; it never takes pointer events,
 * so the edge underneath stays clickable.
 */
export function EdgeLabel({ text, x, y }: { text: string; x: number; y: number }) {
  return (
    <span
      className="pointer-events-none absolute rounded-full border border-stroke bg-surface-raised px-1.5 py-px text-[10px] leading-none font-semibold text-label-secondary uppercase"
      style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
    >
      {text}
    </span>
  );
}
