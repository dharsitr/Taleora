"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Compass,
  Library,
  BookMarked,
  Target,
  Settings,
  Sparkles,
  CheckCircle2,
  Feather,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useDailyReadingProgress } from "@/lib/stats/use-daily-reading-progress";
import { useAuth } from "@/lib/auth/use-auth";

export interface NavItemDef {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

export const MAIN_NAV_ITEMS: NavItemDef[] = [
  { label: "Discover", href: "/discover", icon: Compass },
  { label: "My Library", href: "/library", icon: Library },
  { label: "Saved Bookmarks", href: "/bookmarks", icon: BookMarked },
  { label: "Reading Goals", href: "/goals", icon: Target },
  { label: "Preferences", href: "/settings", icon: Settings },
];

export const AUTHOR_NAV_ITEMS: NavItemDef[] = [
  { label: "Author Studio", href: "/studio", icon: Feather },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const [isRedirecting, setIsRedirecting] = React.useState(false);
  const {
    minutesReadToday,
    dailyGoalMinutes,
    booksCompleted,
    progressPercent,
    hasGoal,
  } = useDailyReadingProgress();

  const handleGoalCardClick = (e: React.MouseEvent) => {
    if (!user) {
      e.preventDefault();
      setIsRedirecting(true);
      router.push(`/login?next=/goals&notice=${encodeURIComponent("Sign in to view your reading goals")}`);
    }
  };

  return (
    <aside className="hidden md:flex flex-col w-60 border-r border-border bg-card p-4 gap-6 shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto self-start">
      {/* Navigation Section */}
      <div className="flex flex-col gap-1">
        <span className="px-2.5 text-[10px] font-mono font-medium tracking-widest text-muted-foreground uppercase">
          Catalog
        </span>
        <nav className="flex flex-col gap-0.5 mt-1.5">
          {MAIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            const itemHref =
              !user && item.href === "/goals"
                ? `/login?next=/goals&notice=${encodeURIComponent("Sign in to view your reading goals")}`
                : item.href;

            return (
              <Link
                key={item.href}
                href={itemHref}
                prefetch={true}
                className={cn(
                  "flex items-center justify-between px-2.5 py-2 rounded text-[13px] transition-colors",
                  isActive
                    ? "bg-secondary text-foreground font-semibold"
                    : "text-muted-foreground font-medium hover:bg-secondary/60 hover:text-foreground"
                )}
              >
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={cn(
                      "w-4 h-4 transition-colors",
                      isActive ? "text-foreground" : "text-muted-foreground"
                    )}
                  />
                  <span>{item.label}</span>
                </div>
                {isActive ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                ) : item.badge ? (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-secondary border border-border text-muted-foreground">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Creator Studio Section - only visible for logged in authors */}
      {user && (
        <div className="flex flex-col gap-1 pt-2 border-t border-border">
          <span className="px-2.5 text-[10px] font-mono font-medium tracking-widest text-muted-foreground uppercase">
            Publishing
          </span>
          <nav className="flex flex-col gap-0.5 mt-1.5">
            {AUTHOR_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  className={cn(
                    "flex items-center justify-between px-2.5 py-2 rounded text-[13px] transition-colors",
                    isActive
                      ? "bg-secondary text-foreground font-semibold"
                      : "text-muted-foreground font-medium hover:bg-secondary/60 hover:text-foreground"
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon
                      className={cn(
                        "w-4 h-4 transition-colors",
                        isActive ? "text-foreground" : "text-muted-foreground"
                      )}
                    />
                    <span>{item.label}</span>
                  </div>
                  {isActive && (
                    <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      )}

      {/* Daily Reading Progress Card */}
      <Link
        href={user ? "/goals" : `/login?next=/goals&notice=${encodeURIComponent("Sign in to view your reading goals")}`}
        onClick={handleGoalCardClick}
        prefetch={true}
        className="mt-auto p-3.5 rounded-md border border-border bg-background flex flex-col gap-2.5 hover:border-foreground/30 transition-colors cursor-pointer group"
        title={user ? (hasGoal ? "View and adjust Reading Goals" : "Set your Daily Reading Goal") : "Sign in to view your reading goals"}
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Daily Goal
          </span>
          {!user ? (
            <span className="text-[11px] font-mono text-accent">
              {isRedirecting ? "..." : "Sign in"}
            </span>
          ) : (
            <span className="text-xs font-mono font-semibold text-foreground">
              {progressPercent}%
            </span>
          )}
        </div>

        {!user ? (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Track streaks &amp; cadence</span>
            <span className="font-mono text-foreground group-hover:underline">&rarr;</span>
          </div>
        ) : (
          <>
            <div className="w-full bg-secondary h-1.5 rounded-sm overflow-hidden">
              <div
                className="bg-accent h-full transition-all duration-300"
                style={{ width: `${Math.min(progressPercent, 100)}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
              <span>{minutesReadToday}m / {dailyGoalMinutes}m</span>
              <span className="flex items-center gap-1 text-foreground">
                <CheckCircle2 className="w-3 h-3 text-accent" />
                {booksCompleted}
              </span>
            </div>
          </>
        )}
      </Link>
    </aside>
  );
}
