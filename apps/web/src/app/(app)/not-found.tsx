import Link from "next/link";

export default function NotFound() {
  return (
    <div className="gutter grid justify-items-start gap-5 py-16">
      <h1 className="heading">Nothing here</h1>
      <p className="max-w-[52ch] text-muted">
        This investigation doesn&apos;t exist, or it belongs to another org. Try switching orgs from
        the menu at the top.
      </p>
      <Link href="/" className="btn btn-solid">
        All investigations
      </Link>
    </div>
  );
}
