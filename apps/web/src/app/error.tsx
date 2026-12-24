"use client";

import { signOutAction } from "./(app)/shell-actions";

// Last-resort screen for anything that breaks a page or the signed-in layout.
// It always offers a way out: try again, or sign out and start fresh.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="gutter grid justify-items-start gap-5 py-16">
      <h1 className="heading">Something went wrong</h1>
      <p className="max-w-[52ch] text-muted">
        This page couldn&apos;t load. Try again, or sign out and back in.
        {error.digest && (
          <>
            {" "}
            Reference: <code className="address text-[0.875rem]">{error.digest}</code>
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="btn btn-solid">
          Try again
        </button>
        <form action={signOutAction}>
          <button className="btn">Sign out</button>
        </form>
      </div>
    </main>
  );
}
