"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Feather, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/components/auth/AuthProvider";
import { TempBookUploadModal } from "@/components/library/TempBookUploadModal";
import type { BookWithAuthorAndGenres } from "@/types/books";
import type { UserHomeStats } from "@/types/stats";

interface HeroSectionProps {
  featuredBook?: BookWithAuthorAndGenres | null;
  userStats?: UserHomeStats | null;
}

export function HeroSection({ featuredBook, userStats }: HeroSectionProps) {
  const { user, profile } = useAuth();
  const bookTitle = featuredBook?.title || "Taleora Library";
  const authorName = featuredBook?.author?.name || "Taleora Edition";
  const bookSlug = featuredBook?.slug;

  const isLoggedIn = Boolean(userStats?.isLoggedIn || user);
  const streakDays = userStats?.streakDays ?? 0;
  const todayMinutes = userStats?.todayMinutes ?? 0;
  const dailyGoalMinutes = userStats?.dailyGoalMinutes ?? profile?.daily_reading_goal_minutes ?? 30;
  const currentRead = userStats?.currentRead;

  const [tempUploadOpen, setTempUploadOpen] = React.useState(false);

  const displayPercentage = isLoggedIn && currentRead ? (currentRead.progressPercentage ?? 0) : 0;
  const ringPercent = Math.min(
    100,
    Math.round((todayMinutes / Math.max(1, dailyGoalMinutes)) * 100)
  );

  const displayTitle =
    isLoggedIn && currentRead
      ? currentRead.chapterTitle
        ? `Ch. ${currentRead.chapterNumber || 1} · ${currentRead.chapterTitle}`
        : currentRead.bookTitle
      : featuredBook
      ? featuredBook.title
      : "Open a story to begin";

  const primaryHref =
    isLoggedIn && currentRead?.bookSlug
      ? `/read/${currentRead.bookSlug}`
      : bookSlug
      ? `/books/${bookSlug}`
      : "/library";

  const primaryLabel =
    isLoggedIn && currentRead ? "Continue Reading" : "Start Reading";

  return (
    <section className="rounded-md border border-border bg-card p-6 sm:p-8 lg:p-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Column: Swiss Typographic Headline & Actions */}
        <div className="lg:col-span-7 flex flex-col gap-5 text-left">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-secondary border border-border text-[11px] font-mono uppercase tracking-wider text-muted-foreground w-fit">
            <span className="w-1.5 h-1.5 rounded-full bg-accent" />
            <span>Catalog &amp; Independent Press</span>
          </div>

          <h1 className="font-sans text-3xl sm:text-4xl lg:text-[2.75rem] font-semibold tracking-tight text-foreground leading-[1.1]">
            A quiet catalog for{" "}
            <span className="font-serif italic font-normal text-foreground">
              unhurried reading.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-xl">
            Distraction-free typography, structured reading cadence, and a studio
            for independent authors—built without clutter.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Link href={primaryHref}>
              <Button size="lg" className="h-10 px-5 text-xs sm:text-sm font-medium gap-2">
                <span>{primaryLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </Link>

            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => setTempUploadOpen(true)}
              className="h-10 px-4 text-xs sm:text-sm font-medium gap-2"
            >
              <Upload className="w-3.5 h-3.5 text-muted-foreground" />
              <span>Upload EPUB / TXT</span>
            </Button>

            <Link href="/studio">
              <Button
                variant="ghost"
                size="lg"
                className="h-10 px-4 text-xs sm:text-sm font-medium gap-2"
              >
                <Feather className="w-3.5 h-3.5 text-muted-foreground" />
                <span>Author Studio</span>
              </Button>
            </Link>
          </div>

          <TempBookUploadModal
            isOpen={tempUploadOpen}
            onClose={() => setTempUploadOpen(false)}
            onSuccess={() => {}}
          />
        </div>

        {/* Right Column: Featured Edition & Reading Cadence Card */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <Link
            href={bookSlug ? `/books/${bookSlug}` : "/library"}
            className="group flex items-center gap-4 p-4 rounded-md border border-border bg-background hover:border-foreground/30 transition-colors"
          >
            {/* Clean Rectangular Book Cover */}
            <div
              className={`w-20 h-28 shrink-0 rounded-sm border border-border relative overflow-hidden flex flex-col justify-between p-2.5 ${
                featuredBook?.cover_gradient
                  ? `bg-gradient-to-br ${featuredBook.cover_gradient}`
                  : "bg-zinc-900"
              }`}
            >
              {featuredBook?.cover_image_url ? (
                <Image
                  src={featuredBook.cover_image_url}
                  alt={bookTitle}
                  fill
                  sizes="80px"
                  priority
                  unoptimized={
                    !featuredBook.cover_image_url.includes(".supabase.co") &&
                    !featuredBook.cover_image_url.startsWith("/")
                  }
                  className="object-cover"
                />
              ) : (
                <>
                  <span className="text-[8px] font-mono uppercase tracking-widest text-white/70">
                    Edition
                  </span>
                  <span className="font-serif text-[11px] font-semibold text-white leading-tight line-clamp-3">
                    {bookTitle}
                  </span>
                </>
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Featured Edition
              </span>
              <h2 className="font-serif text-lg font-semibold text-foreground leading-snug line-clamp-2 group-hover:underline">
                {bookTitle}
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                {authorName}
              </p>
              {featuredBook && (
                <div className="flex items-center gap-3 pt-1 text-[11px] font-mono text-muted-foreground">
                  <span>{featuredBook.total_chapters} ch</span>
                  <span>·</span>
                  <span>{featuredBook.estimated_read_time_minutes}m read</span>
                </div>
              )}
            </div>
          </Link>

          {/* Compact Monospace Reading Cadence Strip */}
          <div className="p-4 rounded-md border border-border bg-background flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 uppercase tracking-wider text-muted-foreground">
                <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                {isLoggedIn && currentRead ? "In Progress" : "Daily Cadence"}
              </span>
              <span className="font-semibold text-foreground">
                {isLoggedIn && currentRead
                  ? `${displayPercentage}%`
                  : `${todayMinutes}m / ${dailyGoalMinutes}m`}
              </span>
            </div>

            <p className="text-xs font-medium text-foreground truncate" title={displayTitle}>
              {displayTitle}
            </p>

            <div className="w-full h-1.5 rounded-sm bg-secondary overflow-hidden">
              <div
                className="h-full bg-accent transition-all duration-300"
                style={{
                  width: `${
                    isLoggedIn && currentRead
                      ? Math.max(displayPercentage, 2)
                      : ringPercent
                  }%`,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground pt-0.5">
              <span>
                Streak: <strong className="text-foreground">{streakDays}d</strong>
              </span>
              <Link href="/goals" className="text-accent hover:underline">
                View Goals &rarr;
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
