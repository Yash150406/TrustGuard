"use client";

import { usePathname } from "next/navigation";
import { useActionState } from "react";
import { startScan } from "./actions";

export function ScanForm({ compact = false }: { compact?: boolean }) {
  const [state, action, pending] = useActionState(startScan, {});
  const height = compact ? "min-h-[50px]" : "min-h-[58px]";
  return (
    // The button isn't `disabled` while a check starts, because that would drop keyboard focus.
    <form action={action} onSubmit={(e) => pending && e.preventDefault()}>
      <div className="flex max-sm:flex-col">
        <label htmlFor="target" className="sr-only">
          Link to check
        </label>
        <input
          id="target"
          name="target"
          required
          maxLength={2048}
          defaultValue={state.target}
          inputMode="url"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Paste a link"
          aria-invalid={state.error ? true : undefined}
          aria-describedby={compact ? "target-error" : "target-error target-hint"}
          className={`field address min-w-0 flex-1 max-sm:flex-none max-sm:border-b-0 ${height}`}
        />
        <button
          aria-disabled={pending}
          className={`btn btn-solid min-w-[9.5em] shrink-0 ${height}`}
        >
          {pending ? "Checking…" : "Check link"}
        </button>
      </div>
      <p id="target-error" role="alert" className="mt-3 font-semibold text-high empty:hidden">
        {state.error}
      </p>
      {!compact && (
        <p id="target-hint" className="mt-3.5 text-sm text-muted">
          Skip one-time links, such as sign-in emails. Checking one can use it up.
        </p>
      )}
    </form>
  );
}

// On a report the link box moves into the header, so the next link is one paste away.
export function HeaderScan() {
  if (!usePathname().startsWith("/investigations/")) return null;
  return (
    <div className="order-2 mt-2 basis-full max-sm:col-span-2 lg:order-none lg:mt-0 lg:flex-1 lg:basis-0">
      <ScanForm compact />
    </div>
  );
}

export function ScanAgain({ target }: { target: string }) {
  const [state, action, pending] = useActionState(startScan, {});
  return (
    <form action={action} onSubmit={(e) => pending && e.preventDefault()}>
      <input type="hidden" name="target" value={target} />
      <button aria-disabled={pending} className="btn">
        Check it again
      </button>
      {state.error && (
        <p role="alert" className="mt-3 font-semibold text-high">
          {state.error}
        </p>
      )}
    </form>
  );
}
