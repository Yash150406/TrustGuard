import Link from "next/link";

const TRICKS = [
  {
    specimen: (
      <>
        short.example/x7 → <mark className="flagged">parcel-help.example</mark>
      </>
    ),
    title: "A different destination",
    text: "The link ends up on a different site from the one it shows.",
  },
  {
    specimen: (
      <>
        ex<mark className="flagged">а</mark>mple.com
      </>
    ),
    title: "Lookalike letters",
    text: (
      <>
        That “а” is Cyrillic. The real address is{" "}
        <span className="whitespace-nowrap">xn--exmple-4nf.com</span>.
      </>
    ),
  },
  {
    specimen: (
      <>
        https://<mark className="flagged">bank.example@</mark>203.0.113.9
      </>
    ),
    title: "A name in front of the real one",
    text: "Browsers ignore everything before the @. This link goes to a bare number.",
  },
  {
    specimen: (
      <>
        Password <mark className="flagged">••••••••</mark>
      </>
    ),
    title: "A password prompt",
    text: "You see exactly which site would receive it.",
  },
  {
    specimen: <mark className="flagged">invoice.pdf.exe</mark>,
    title: "A file instead of a page",
    text: "You get the file’s name. The file itself is thrown away.",
  },
  {
    specimen: (
      <>
        <mark className="flagged">http:</mark>
        {"//"}shop.example/pay
      </>
    ),
    title: "A weak connection",
    text: "No encryption, or a security certificate that isn’t valid.",
  },
  {
    specimen: (
      <>
        <mark className="flagged">192.168.1.1</mark>/admin
      </>
    ),
    title: "A reach into private networks",
    text: "Pages that try to contact devices near the server are blocked and reported.",
  },
];

const LIMITS = [
  [
    "It can’t prove a link is safe",
    "There’s no list of known scams behind this yet, and some sites show a scanner a harmless page. If you weren’t expecting a link, don’t open it.",
  ],
  [
    "The visit can be noticed",
    "The site’s owner can tell that someone opened the link. They see the server, not your device.",
  ],
  [
    "The page never reaches you",
    "Each check uses a new browser that is deleted afterwards. You only get text and a picture.",
  ],
];

// The first screen, for visitors and members alike. `children` goes under the pitch (sign-in
// buttons or the link box), `after` between the pitch and the explanation.
// On wide screens it slides up under the 76px header, so the fishing line can leave the page.
export function StartScreen({
  children,
  after,
}: {
  children: React.ReactNode;
  after?: React.ReactNode;
}) {
  return (
    <>
      <section className="gutter relative grid content-start gap-10 overflow-clip pt-6 md:-mt-[76px] md:min-h-[min(780px,92vh)] md:pt-[calc(76px+clamp(20px,5vh,60px))] md:pb-16">
        <div className="relative z-1 md:w-1/2">
          <h1 className="max-w-[12ch] text-[clamp(2.5rem,5.2vw,4.25rem)] leading-none font-[750] tracking-[-0.03em]">
            See inside a link without opening it
          </h1>
          <p className="mt-5 mb-8 max-w-[46ch] text-[1.1875rem] text-muted">
            TrustGuard opens it in a throwaway browser on the server, then shows you a picture of
            the page and anything suspicious about it.
          </p>
          {children}
          <p className="mt-4">
            <Link href="/example" className="text-link inline-flex min-h-11 items-center">
              See an example report
            </Link>
          </p>
        </div>
        <Envelope />
      </section>

      {after}

      <section className="gutter on-paper py-[clamp(56px,8vw,104px)]" aria-labelledby="tricks-h">
        <h2 id="tricks-h" className="text-[clamp(1.9rem,3.6vw,2.75rem)] tracking-[-0.02em]">
          Tricks it looks for
        </h2>
        <ul className="mt-[clamp(24px,4vw,48px)] border-b border-paper-hair">
          {TRICKS.map((t) => (
            <li
              key={t.title}
              className="grid gap-x-12 gap-y-2.5 border-t border-paper-hair py-6 md:grid-cols-[1.25fr_1fr] md:items-center"
            >
              <div className="address text-[clamp(1rem,2.3vw,1.75rem)] font-medium">
                {t.specimen}
              </div>
              <div>
                <h3 className="text-lg">{t.title}</h3>
                <p className="mt-1 max-w-[52ch] text-on-paper-muted">{t.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section
        className="gutter bg-steel pt-[clamp(56px,8vw,104px)] pb-10 text-on-steel"
        aria-labelledby="limits-h"
      >
        <h2 id="limits-h" className="text-[clamp(1.9rem,3.6vw,2.75rem)] tracking-[-0.02em]">
          Before you rely on it
        </h2>
        <div className="mt-[clamp(24px,4vw,44px)] grid gap-x-12 gap-y-8 md:grid-cols-3">
          {LIMITS.map(([title, text]) => (
            <div key={title}>
              <h3 className="text-lg">{title}</h3>
              <p className="mt-2 text-on-steel-muted">{text}</p>
            </div>
          ))}
        </div>
        <p className="mt-[clamp(48px,7vw,88px)] border-t border-white/18 pt-5 text-sm text-on-steel-muted">
          TrustGuard
        </p>
      </section>
    </>
  );
}

function Envelope() {
  return (
    <svg
      viewBox="0 0 800 640"
      role="img"
      aria-label="X-ray of a sealed envelope. Inside, behind the letter, is a fish hook marked with a red box."
      className="xray mb-3 w-[118%] max-w-none md:absolute md:top-14 md:left-[53%] md:mb-0 md:w-[max(54vw,640px)]"
    >
      <g transform="rotate(-6 400 340)">
        <rect className="o" x="60" y="130" width="700" height="440" rx="16" opacity=".5" />
        <path
          className="o"
          d="M60 146 390 372a34 34 0 0 0 40 0L760 146v-6a10 10 0 0 0-10-10H70a10 10 0 0 0-10 10z"
          opacity=".42"
        />
        <path className="o" d="M60 560 330 330 60 150zM760 560 490 330l270-180z" opacity=".22" />
        <g transform="rotate(3 400 340)">
          <path className="o" d="M130 190h560v330H130z" opacity=".34" />
          <path
            className="edge"
            d="M176 242h190M176 282h440M176 316h412M176 350h440M176 384h300M176 448h150"
            strokeWidth="9"
            opacity=".5"
          />
        </g>
        <path className="o" d="M640 160h84v100h-84z" opacity=".75" />
        <path className="edge" d="M640 160h84v100h-84z" strokeWidth="7" strokeDasharray="7 6" />
        <path className="edge" d="M61 146 390 372a34 34 0 0 0 40 0L759 146" strokeWidth="3" />
        <rect className="edge" x="60" y="130" width="700" height="440" rx="16" strokeWidth="3" />
        <path
          className="m"
          fill="none"
          strokeLinecap="round"
          d="M178 236V160a20 20 0 0 1 40 0v98a13 13 0 0 1-26 0v-84"
          strokeWidth="8"
          opacity=".85"
        />
      </g>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {/* The line leaves through the top on wide screens and to the side on narrow ones. */}
        <path className="m max-md:hidden" d="M452 176C452 96 500 60 454-160" strokeWidth="4" />
        <path className="m md:hidden" d="M452 176C452 70 560 44 860 40" strokeWidth="4" />
        <circle className="m" cx="452" cy="200" r="22" strokeWidth="15" />
        <path className="m" d="M452 224v170a82 82 0 0 1-164 0v-24" strokeWidth="30" opacity=".92" />
        <path
          className="m barb"
          d="m277 366 9-62 14 42 34 42-34-14z"
          strokeWidth="8"
          opacity=".92"
        />
        <path
          className="core"
          d="M452 232v162a82 82 0 0 1-164 0v-34"
          strokeWidth="8"
          opacity=".9"
        />
      </g>
      <path className="mark" d="M232 150h276v352H232z" strokeWidth="6" />
      <path className="tab" d="M229 499h282v50H229z" />
      <text x="370" y="533" textAnchor="middle">
        Asks for a password
      </text>
    </svg>
  );
}
