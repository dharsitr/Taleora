import * as React from "react";
import Link from "next/link";
import { BookOpen, Feather } from "lucide-react";

export function Footer() {
  return (
    <footer className="w-full border-t border-border bg-card text-foreground py-8 px-4 sm:px-8 transition-colors mt-auto pb-24 md:pb-8">
      <div className="max-w-6xl mx-auto flex flex-col gap-6">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded bg-primary text-primary-foreground flex items-center justify-center">
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <span className="font-sans text-sm font-semibold tracking-tight">Taleora</span>
            </div>
            <p className="text-xs text-muted-foreground max-w-sm">
              A typographic catalog and distraction-free reader for independent books and serials.
            </p>
          </div>

          {/* Quick links */}
          <div className="flex flex-wrap items-center gap-5 text-xs text-muted-foreground">
            <Link href="/library" className="hover:text-foreground transition-colors">
              Library
            </Link>
            <Link href="/explore" className="hover:text-foreground transition-colors">
              Explore Shelves
            </Link>
            <Link href="/goals" className="hover:text-foreground transition-colors">
              Reading Streaks
            </Link>
            <Link href="/settings" className="hover:text-foreground transition-colors">
              Reader Settings
            </Link>
            <Link href="/feedback" className="hover:text-foreground transition-colors">
              Feedback
            </Link>
            <Link href="/terms" className="hover:text-foreground transition-colors">
              Terms
            </Link>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-5 border-t border-border text-[11px] font-mono text-muted-foreground">
          <p className="flex items-center gap-1.5">
            <Feather className="w-3 h-3 text-muted-foreground" />
            <span>Taleora Publishing &amp; Reading System</span>
          </p>
          <p>© {new Date().getFullYear()} Taleora</p>
        </div>
      </div>
    </footer>
  );
}
