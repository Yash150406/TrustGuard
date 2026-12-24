# Design

Two directions: X-ray for the app and website (chosen by the owner on 2026-12-24, replacing "Signal room"), and Analyst report for PDFs (chosen on 2026-10-12).

## App and website: X-ray

An airport scanner for links: you see what's inside without opening it.

- **Color with a reason.** Baggage scanners show paper in orange and metal in steel blue. Orange and steel are the brand; red marks a flagged item and nothing else. "Suspicious" uses a darker orange. "Low risk" stays in the text color: there is no green, because a scan can't prove a link safe.
- **Shape.** Flat areas that run edge to edge, square corners, 1px rules between rows. No cards, no gradients. The only shadow is under the picture of a page.
- **The red box.** The frame a scanner operator draws around something. It is on the envelope and around the suspicious part of each example address.
- **Start screen.** One component, `components/start-screen.tsx`, for visitors (sign-in buttons) and members (link box, then their investigations). `/example` is a public sample report, scored by the real rules.
- **Report.** The page's picture on the steel side, the answer beside it. On phones: verdict, picture, details. The score is a number over a bar with the two limits marked. Confidence is a separate line, never merged into the score.
- **Addresses.** Always JetBrains Mono with ligatures off, the real site in bold, never cut off in a way that hides it. Links from scanned pages are never clickable.
- **Type.** Archivo for everything else, slightly wide for headings. Sentence case, no all-caps labels.
- **Motion.** One: the beam that crosses the picture frame while a page is being opened. It stands still when the visitor asks for reduced motion.
- **Dark theme.** Follows the visitor's device. Same system, with the envelope glowing the way a scan looks on a dark monitor.

### Tokens

Defined once in `apps/web/src/app/globals.css` with `light-dark()` and exposed to Tailwind under the same names. Shared pieces there are `gutter`, `heading`, `btn`, `btn-solid`, `field`, `address` and `flagged`.

| Token | Light | Dark |
|---|---|---|
| bg | `#ffffff` | `#08141c` |
| fg | `#0d2331` | `#eaf2f6` |
| muted | `#4a5f6c` | `#a3b7c3` |
| steel | `#0f3a52` | `#0d2b3d` |
| paper | `#ffc580` | `#38220d` |
| button | `#0f3a52` | `#ffa347` |
| warn | `#a34e06` | `#ffa347` |
| high | `#c01c13` | `#ff8a75` |

### Investigation assistant panel

"Ask about this result" goes in the report's text column, after the path. Questions are right-aligned on steel, answers are plain text with source chips inline after each claim. Suggested questions sit above the input as outline buttons. A line under the input says answers only use this investigation's evidence. Built in phase 11.

## PDF reports: Analyst report

A findings document someone can forward to a manager.

- Cool white paper, a 2px rule under the header line (investigation ID and time).
- A plain-language headline that states the finding ("A fake Northwind Bank login page, six days old"), the target URL in mono under it.
- A verdict seal (score and level in a ring, slightly rotated) next to a two-sentence verdict and the confidence note.
- Numbered findings with their point values, then the redirect chain, a sources table and recommended actions.
- Artifact ID and SHA-256 in the footer.
- Newsreader for headings, Public Sans for text.
