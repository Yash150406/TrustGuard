"use client";

import { useActionState } from "react";
import { startScan } from "./actions";

const button =
  "flex shrink-0 items-center justify-center gap-3 rounded-full bg-fg font-semibold text-bg transition-transform duration-300 ease-spring active:scale-[0.98] disabled:opacity-50";

export function ScanForm() {
  const [state, action, pending] = useActionState(startScan, {});
  return (
    <form action={action} className="grid gap-3">
      <div className="flex flex-col gap-2 rounded-[1.75rem] border border-hair p-1.5 transition-colors duration-300 ease-spring focus-within:border-muted sm:flex-row sm:rounded-full">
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
          aria-describedby="target-error target-hint"
          className="min-w-0 flex-1 bg-transparent px-5 py-3 font-mono text-[15px] text-fg outline-none placeholder:font-sans placeholder:text-muted"
        />
        <button type="submit" disabled={pending} className={`${button} py-1.5 pr-1.5 pl-5`}>
          {pending ? "Starting" : "Investigate"}
          <span className="grid size-9 place-items-center rounded-full bg-bg/10" aria-hidden="true">
            <svg
              viewBox="0 0 16 16"
              className="size-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 8h10M9 4l4 4-4 4" />
            </svg>
          </span>
        </button>
      </div>
      <p id="target-error" role="alert" className="px-5 text-sm text-high empty:hidden">
        {state.error}
      </p>
      <p id="target-hint" className="px-5 text-sm text-muted">
        Skip one-time links, such as sign-in emails. Checking one can use it up.
      </p>
    </form>
  );
}

export function ScanAgain({ target }: { target: string }) {
  const [state, action, pending] = useActionState(startScan, {});
  return (
    <form action={action} className="grid justify-items-start gap-2">
      <input type="hidden" name="target" value={target} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-full border border-hair px-4 py-2 text-sm font-semibold text-fg transition-transform duration-300 ease-spring active:scale-[0.97] disabled:opacity-40"
      >
        Scan again
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-high">
          {state.error}
        </p>
      )}
    </form>
  );
}
