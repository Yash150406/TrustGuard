// An address with the part that matters picked out: the site it really belongs to.
// Everything before an @ is a disguise, so it is struck out and kept short.
export function Address({ url }: { url: string }) {
  const u = new URL(url);
  const name = u.username.length > 24 ? `${u.username.slice(0, 24)}…` : u.username;
  const rest = u.pathname + u.search;
  return (
    <span className="font-mono text-[13px] leading-relaxed text-muted [overflow-wrap:anywhere]">
      {u.protocol}
      {"//"}
      {name && <s>{name}@</s>}
      <span className="font-medium text-fg">{u.host}</span>
      {rest === "/" ? "" : rest.length > 160 ? `${rest.slice(0, 160)}…` : rest}
    </span>
  );
}
