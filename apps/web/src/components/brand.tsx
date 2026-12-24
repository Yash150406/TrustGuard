import Link from "next/link";

export function Brand() {
  return (
    <Link
      href="/"
      className="inline-flex min-h-11 items-center gap-2.5 text-lg font-bold [font-stretch:112%]"
    >
      <svg
        viewBox="0 0 28 28"
        className="size-[30px]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        aria-hidden="true"
      >
        <path d="M3 9V3h6M19 3h6v6M25 19v6h-6M9 25H3v-6" />
        <circle cx="14" cy="14" r="4.5" stroke="none" fill="light-dark(#e87f16, #ffa347)" />
      </svg>
      TrustGuard
    </Link>
  );
}

// Pages outside the signed-in app: just the name, and room for one action.
export function PlainHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="gutter relative z-10 flex flex-wrap items-center justify-between gap-x-10 gap-y-2 py-4">
      <Brand />
      {children}
    </header>
  );
}
