import type { Signal, SourceResult } from "@trustguard/core";

// What a reputation source answers. It never throws: a source that fails lowers confidence,
// it never fails the investigation or counts as clean.
export type SourceCheck = { result: SourceResult; signals: Signal[] };

export const NEEDS_KEY = "Not connected yet. It needs an API key.";
export const TIMEOUT_MS = 10_000;
