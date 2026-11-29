import Link from "next/link";
import {
  FileText,
  GraduationCap,
  ListTree,
  LogOut,
  Mail,
  Settings,
  Sparkles,
  Store,
  TrendingUp,
} from "lucide-react";
import type { Metadata } from "next";

import { Hero } from "@/components/ui/hero";
import { ThemeToggle } from "@/features/settings/ThemeToggle";
import { logoutAction } from "@/features/access-gate/api/actions";

export const metadata: Metadata = {
  title: "More",
};

/**
 * v2.1.0: Budgets, Accounts, Recurring, and Imports all moved out of
 * here — Budgets was absorbed into Dashboard, and Accounts/Recurring/
 * Imports are reachable from the new Log tab instead. What's left is
 * genuinely secondary: net worth, the Merchant Dictionary's admin
 * screens, tax reporting, and account settings.
 *
 * v3.4.14: Transactions moved out too, joining Accounts/Imports on
 * Log — it's the primary add/edit/delete screen again (Recurring,
 * which used to hold that spot on Log, is gone entirely), so it
 * belongs one tap away, not filed under secondary/admin screens here.
 */
const ITEMS = [
  {
    href: "/net-worth",
    label: "Net worth",
    description: "Everything you own minus everything you owe.",
    icon: TrendingUp,
  },
  {
    href: "/merchants",
    label: "Merchants",
    description: "Every merchant Atlas has seen, with categories and spend.",
    icon: Store,
  },
  {
    href: "/categories",
    label: "Categories",
    description:
      "The Merchant Dictionary's category list — rename, add, deactivate.",
    icon: ListTree,
  },
  {
    href: "/ais",
    label: "AIS",
    description:
      "Annual Information Statement, FY 2025-26 — income, TDS/TCS, and big transactions explained.",
    icon: FileText,
  },
  {
    href: "/ahaana-progress",
    label: "Ahaana's Progress",
    description:
      "Her weekly schedule, completion rate, and session notes — read-only, from her own mini app.",
    icon: Sparkles,
  },
  {
    href: "/education/exams",
    label: "Exam library",
    description: "Manage papers, mark schemes and inserts for Ahaana.",
    icon: GraduationCap,
  },
  {
    href: "/school-mails",
    label: "School mails",
    description:
      "Daily school email reports shared with Telegram — last 10 days.",
    icon: Mail,
  },
  {
    href: "/settings",
    label: "Settings",
    description: "Base currency, timezone.",
    icon: Settings,
  },
] as const;

export default function MorePage() {
  return (
    <div>
      <Hero title="More" />
      <div className="space-y-4 p-5 sm:p-8">
        <ul className="rounded-[20px] bg-surface shadow-[0_1px_2px_rgba(28,20,36,0.04),0_4px_14px_rgba(28,20,36,0.05)]">
          {ITEMS.map((item) => (
            <li
              key={item.href}
              className="border-b border-line last:border-b-0"
            >
              <Link
                href={item.href}
                className="flex items-center gap-4 px-[18px] py-3.5 transition-colors hover:bg-bg"
              >
                <item.icon
                  className="size-5 shrink-0 text-ink-faint"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{item.label}</p>
                  <p className="text-xs text-ink-faint">{item.description}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>

        <ThemeToggle />

        <form action={logoutAction}>
          <button
            type="submit"
            className="flex w-full items-center gap-3 rounded-[20px] bg-negative-soft px-[18px] py-3.5 text-sm font-semibold text-negative transition-colors hover:opacity-80"
          >
            <LogOut className="size-5 shrink-0" aria-hidden="true" />
            Log out of this device
          </button>
        </form>
      </div>
    </div>
  );
}
