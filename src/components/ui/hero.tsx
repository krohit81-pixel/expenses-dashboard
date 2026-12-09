import Link from "next/link";
import type { ReactNode } from "react";

import { APP_VERSION, getIndiaDateLabel } from "@/lib/version";

interface HeroProps {
  /** The page name, e.g. "Transactions" — now a real heading (v1.1.1), not a small secondary label. See the note below for why it used to be de-emphasized and isn't anymore. */
  title?: string;
  /** Small label above the headline amount, e.g. "Net across all accounts". */
  label?: string;
  /** The big headline number, e.g. "₹4,82,150". Pass pre-formatted text. */
  amount?: string;
  /** Small caption under the amount, e.g. the period or a one-line explainer. */
  sub?: string;
  /** Small caption directly under the "Atlas" wordmark (v3.1.0) — e.g.
   * Dashboard's "August 2026 cycle". A lighter-weight alternative to
   * `title`/`label`/`amount`/`sub` for a page whose own first body card
   * carries the actual headline number instead of Hero. Optional; most
   * pages still just use `title`. */
  subtitle?: string;
  /** Extra content below the headline block — period pickers, etc. */
  children?: ReactNode;
  /** Small control rendered top-right, before the date (v2.5.2) — e.g.
   * the theme toggle button on the public /calendar page, where the
   * full Appearance card on More isn't reachable without logging in. */
  topRightAction?: ReactNode;
  sharedAccess?: boolean;
}

/**
 * Header used at the top of every page. Plain rectangle (no rounded
 * corners) and a fixed minimum height — some pages only pass a title
 * (Calendar, Settings, More, ...) while others pass the full
 * title/label/amount/sub set (Dashboard, Budgets), and without a fixed
 * height the header visibly changed size switching between tabs.
 * Bumped from 170px to 190px in v1.1.1 to give the now-larger title room
 * without cramping the label/amount/sub stack on pages that have both.
 *
 * The Atlas brand mark + name is hardcoded here, not a prop — it used to
 * only appear on Dashboard (passed in as that page's `title`), which
 * meant every other page's header didn't read as the same app at all.
 *
 * v1.1.1: title went from a small `text-white/50` caption to a real
 * bold heading, and the brand mark/wordmark both got bigger — the
 * previous sizing under-sold "this is Atlas" and "you're on the
 * Transactions page" on every page that isn't Dashboard. Amount (30px)
 * still reads as the largest element on pages that have one, so the
 * size hierarchy is: amount > title > label/sub — title just moved from
 * "barely there" to "clearly a heading" rather than overtaking amount.
 *
 * v1.1.6: wordmark + brand mark bumped again (22px -> 26px text, 44x52
 * -> 55x65 mark — same aspect ratio, just ~25% larger) at the user's
 * request while already touching this file for the date fix below.
 *
 * v2.5.8: a hamburger icon, linking to /more, now sits immediately
 * left of the wordmark — the "More" tab used to be a fifth item in
 * BottomNav/TopNav (see components/app-nav.tsx); the household wanted
 * it converted to a hamburger and moved up here instead, at the top
 * next to the logo, freeing BottomNav down to four evenly-spaced
 * primary tabs. Plain link, not a dropdown/drawer — every page already
 * renders Hero (the one exception, /onboarding, is a one-time
 * first-run flow that doesn't need it), so this is a reliable, global
 * way to reach /more without inventing new overlay/drawer state.
 *
 * v2.5.9: the atlas-mark.png image (the ring/plane/graduation-cap icon)
 * is gone from here, at the household's request — "just the word
 * 'Atlas' with version is enough." The public/atlas-mark.png asset
 * itself is untouched (still used on /login, a page outside this
 * component). Left column is now just the hamburger + "Atlas" +
 * version.
 *
 * v3.0.0: dropped the deep indigo gradient background (`--hero-1`/
 * `--hero-2`) the household had grown tired of at the time — "keep it
 * something slick, don't need the different color header bar." The
 * header sat flush on the page's own `--bg`, with a hairline
 * `border-line` bottom edge instead of a hard color block, and every
 * element that used to be a white-on-indigo override (icon, wordmark,
 * title, amount, captions) used the same ink/ink-soft/ink-faint/accent
 * tokens the rest of the app already reads by. `amount` moved to
 * `text-accent` (was plain white) to keep it reading as the single
 * loudest thing on the page while a colored backdrop wasn't doing that
 * job. See v4.2.0 below — reverted.
 *
 * v3.1.0: the hamburger moved from the left (next to the wordmark) to
 * the right (paired with the date), and switched from a plain circular
 * icon button to a bordered white rounded-square "menu" button — the
 * household pointed at a different app's header they liked
 * specifically for this arrangement (name/version on the left, a
 * clearly-a-button menu control on the right, next to the date). Left
 * side is now just the wordmark, version, and the new optional
 * `subtitle` line — no icon in front of it. `topRightAction` (the
 * calendar theme toggle) still renders left of the date, same as
 * before, just now also left of the menu button.
 *
 * v3.1.1: `min-h-[190px]` dropped to `min-h-[100px]` — that floor
 * dates from when every bottom-nav page's Hero carried real
 * title/label/amount/sub content tall enough to need it. Since
 * v3.1.0, Dashboard's Hero is chrome-only (wordmark + `subtitle`, no
 * title/label/amount/sub at all — see this file's own v3.1.0 note),
 * so the old floor forced ~90px of dead empty space under it on
 * every load. 100px matches roughly what the shortest real content
 * (wordmark row + one subtitle line) already needs on its own, so
 * it's now a true floor, not a forced gap; pages with more content
 * (title, or the full title/label/amount/sub set) still grow past it
 * exactly as before, unaffected.
 *
 * v4.2.0: the indigo gradient is back, at the household's own later
 * request ("get that back please"). Reapplied onto the *current*
 * structure, not a wholesale revert to the pre-v3.0.0 file — every
 * legitimate improvement made since (the `subtitle` line, the
 * hamburger's move to a bordered top-right button, the `min-h-[100px]`
 * floor, all above) stays exactly as is; only the background/text-color
 * treatment changes back. `amount` goes back to plain white (was
 * `text-accent`) — that v3.0.0 reasoning was specifically about
 * compensating for a flush, colorless backdrop, so it stops applying
 * once the backdrop is colored again. `--hero-1`/`--hero-2` were never
 * removed from `globals.css` (still used by `/login`), so this needed
 * no new tokens, just reusing them here again. `ThemeToggleButton` (the
 * only real `topRightAction`/`children` renderer left — see that file)
 * went back to its own pre-v3.0.0 white-on-indigo pill alongside this.
 */
export function Hero({
  title,
  label,
  amount,
  sub,
  subtitle,
  children,
  topRightAction,
  sharedAccess = false,
}: HeroProps) {
  return (
    <header className="min-h-[100px] bg-gradient-to-br from-[hsl(var(--hero-1))] to-[hsl(var(--hero-2))] px-5 pb-6 pt-6 text-white sm:px-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-[26px] font-extrabold tracking-tight text-white">
              Atlas
            </span>
            {/* v1.1.3: moved next to the wordmark, at the user's request —
                it used to live in the top-right corner paired with the
                date, which read as one throwaway timestamp string rather
                than "this is the version of the app you're looking at."
                v1.1.4: dropped the pill background behind it — plain text
                reads as part of the wordmark, not a separate ui chip. */}
            <span className="shrink-0 whitespace-nowrap font-display text-[11px] font-bold text-white/60">
              v{APP_VERSION}
            </span>
          </div>
          {subtitle && (
            <div className="mt-0.5 text-[11.5px] text-white/65">{subtitle}</div>
          )}
        </div>
        {/* v1.1.6: was a hardcoded per-release date string that only
            got updated by hand alongside APP_VERSION — see the comment
            on getIndiaDateLabel() for why that's what actually produced
            the "wrong timezone" report. This is computed fresh on every
            render, explicitly in India's timezone regardless of where
            the server itself runs. */}
        <div className="flex shrink-0 items-center gap-2.5">
          {topRightAction}
          <span className="whitespace-nowrap font-display text-[12px] font-semibold text-white/50">
            {getIndiaDateLabel()}
          </span>
          {sharedAccess ? (
            <Link
              href="/login"
              className="rounded-[11px] border border-white/25 bg-white/10 px-2.5 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              Switch access
            </Link>
          ) : (
            <Link
              href="/more"
              aria-label="More"
              className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-[17px] fill-none stroke-current stroke-[1.8]"
                strokeLinecap="round"
              >
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
              </svg>
            </Link>
          )}
        </div>
      </div>
      {title && (
        <div className="mt-3 font-display text-lg font-extrabold tracking-tight text-white sm:text-xl">
          {title}
        </div>
      )}
      {label && <div className="mt-4 text-xs text-white/65">{label}</div>}
      {amount && (
        <div className="mt-1 font-display text-[30px] font-extrabold tracking-tight text-white">
          {amount}
        </div>
      )}
      {sub && <div className="mt-1 text-xs text-white/55">{sub}</div>}
      {children}
    </header>
  );
}
