import * as React from "react";
import Link from "next/link";
import { BookMarked, Play, Clock, Sparkles, Flame } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";

interface ReadingProgress {
  progress_percentage: number;
  last_read_at: string;
  book: {
    id: string;
    title: string;
    slug: string;
    subtitle: string | null;
    cover_gradient: string | null;
    cover_accent: string | null;
    total_chapters: number;
  } | null;
  chapter: { chapter_number: number } | null;
}

interface Props {
  progress: ReadingProgress;
}

export function ContinueReadingCard({ progress }: Props) {
  const book = progress.book;
  if (!book) return null;

  const chapterNum = progress.chapter?.chapter_number ?? 1;
  const pct = Math.round(progress.progress_percentage);
  const gradient = book.cover_gradient || "from-amber-700 via-stone-800 to-zinc-950";
  const lastRead = new Date(progress.last_read_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-accent" />
          <h2 className="font-sans text-xs font-mono font-semibold uppercase tracking-widest text-foreground">
            In Progress
          </h2>
        </div>
        <span className="text-[11px] font-mono text-muted-foreground">Last read {lastRead}</span>
      </div>

      <div className="rounded-md border border-border bg-card p-4 sm:p-5 hover:border-foreground/30 transition-colors">
        <div className="flex flex-col md:flex-row items-start md:items-center gap-4 sm:gap-5">
          {/* Clean Book Thumbnail */}
          <div
            className={`w-16 h-22 shrink-0 rounded-sm border border-border bg-gradient-to-br ${gradient} p-2.5 flex flex-col justify-between text-white relative overflow-hidden`}
          >
            <span className="text-[9px] font-mono uppercase tracking-wider text-white/80">
              Ch.{chapterNum}
            </span>
            <span className="font-serif text-[10px] font-semibold leading-tight line-clamp-2">
              {book.title}
            </span>
          </div>

          {/* Reading Details & Progress */}
          <div className="flex-1 flex flex-col gap-2 w-full min-w-0">
            <div>
              <h3 className="font-serif text-lg font-semibold text-foreground truncate">
                {book.title}
              </h3>
              {book.subtitle && (
                <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                  {book.subtitle}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5 w-full">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-muted-foreground">
                  CH {chapterNum} / {book.total_chapters}
                </span>
                <span className="text-foreground font-semibold">{pct}%</span>
              </div>
              <div className="w-full bg-secondary h-1.5 rounded-sm overflow-hidden">
                <div
                  className="bg-accent h-full transition-all duration-300"
                  style={{ width: `${Math.max(pct, 3)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Action Trigger */}
          <div className="w-full md:w-auto flex items-center justify-end shrink-0">
            <Link href={`/read/${book.slug}`} className="w-full md:w-auto">
              <Button size="md" className="w-full md:w-auto gap-2">
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Resume</span>
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
                className="w-full md:w-auto h-11 px-5 rounded-xl text-xs sm:text-sm font-semibold bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-400 text-white shadow-xl shadow-amber-500/25 border border-amber-400/40 transition-all duration-300 hover:-translate-y-0.5 cursor-pointer gap-2"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Resume Chapter {chapterNum}</span>
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
