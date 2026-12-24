// An address with the part that matters in bold: the site it really belongs to. The rest of a
// link can say anything, so a long fake name before an @ is cut to keep the real site in view.
export function Address({ url }: { url: string }) {
  const u = new URL(url);
  const name = u.username.length > 24 ? `${u.username.slice(0, 24)}…` : u.username;
  const rest = u.pathname + u.search;
  return (
    <span className="address text-[0.875rem] leading-[1.6] text-muted">
      {u.protocol}
      {"//"}
      {name && `${name}@`}
      <strong className="text-fg">{u.host}</strong>
      {rest === "/" ? "" : rest.length > 160 ? `${rest.slice(0, 160)}…` : rest}
    </span>
  );
}
