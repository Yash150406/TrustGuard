import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel-shell">
      <div className="panel-core grid justify-items-center gap-3 py-12 text-center">
        <h1 className="font-display text-2xl font-light">Nothing here</h1>
        <p className="max-w-md text-muted">
          This investigation doesn&apos;t exist, or it belongs to another org. Try switching orgs
          from the menu at the top.
        </p>
        <Link href="/" className="rounded-full bg-fg px-5 py-2.5 text-sm font-semibold text-bg">
          All investigations
        </Link>
      </div>
    </div>
  );
}
