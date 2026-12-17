"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Star, Clock, BookOpen, Bookmark, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth/use-auth";
import type { BookWithAuthorAndGenres } from "@/types/books";

interface StoryCardProps {
  book: BookWithAuthorAndGenres;
}

export function StoryCard({ book }: StoryCardProps) {
  const router = useRouter();
  const { user } = useAuth();
  const [isSaved, setIsSaved] = React.useState(false);
  const gradient = book.cover_gradient || "from-amber-700 via-stone-800 to-zinc-950";
  const genre = book.genres[0]?.name ?? "Story";
  const authorName = book.author?.name ?? "Unknown Author";

  const bookHref = `/books/${book.slug}`;

  return (
    <div className="group relative flex flex-col rounded-md border border-border bg-card overflow-hidden transition-colors hover:border-foreground/30">
      {/* Visual Cover Banner */}
      <div
        className={`h-44 w-full bg-gradient-to-br ${gradient} p-4 flex flex-col justify-between text-white relative overflow-hidden border-b border-border`}
      >
        {book.cover_image_url && (
          <Image
            src={book.cover_image_url}
            alt={book.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            unoptimized={!book.cover_image_url.includes(".supabase.co") && !book.cover_image_url.startsWith("/")}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/15" />

        <div className="relative z-10 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded bg-black/60 text-white border border-white/15 text-[10px] font-mono uppercase tracking-wider">
              {genre}
            </span>

            {book.release_schedule && book.release_schedule !== "immediate" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/60 border border-white/15 text-[10px] font-mono text-white/90">
                <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                <span className="capitalize">{book.release_schedule}</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              if (!user) {
                router.push(`/login?next=${encodeURIComponent(`/books/${book.slug}`)}&notice=${encodeURIComponent("Please sign in to bookmark stories")}`);
                return;
              }
              setIsSaved(!isSaved);
            }}
            aria-label={isSaved ? "Remove from bookmarks" : "Save bookmark"}
            className="w-7 h-7 rounded bg-black/50 hover:bg-black/75 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <Bookmark
              className={`w-3.5 h-3.5 ${isSaved ? "fill-white text-white" : ""}`}
            />
          </button>
        </div>

        <div className="relative z-10">
          <Link href={bookHref}>
            <h4 className="font-serif text-base font-semibold leading-snug line-clamp-2 text-white group-hover:underline">
              {book.title}
            </h4>
          </Link>
          <span className="text-[11px] text-white/80 line-clamp-1 mt-0.5 block">
            {authorName}
          </span>
        </div>
      </div>

      {/* Card Body */}
      <div className="flex-1 flex flex-col p-4 gap-2.5">
        <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
          <div className="flex items-center gap-1 text-foreground">
            <Star className="w-3 h-3 fill-foreground" />
            <span>{Number(book.average_rating).toFixed(1)}</span>
            <span className="text-muted-foreground">
              ({book.ratings_count})
            </span>
          </div>
          <span>{book.estimated_read_time_minutes}M READ</span>
        </div>

        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
          {book.description}
        </p>

        <div className="flex flex-wrap gap-1.5 mt-auto pt-2">
          {book.genres.slice(0, 2).map((g) => (
            <span
              key={g.id}
              className="text-[10px] px-2 py-0.5 rounded-md bg-secondary text-secondary-foreground"
            >
              #{g.name}
            </span>
          ))}
        </div>

        <div className="pt-2 border-t border-border/60 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {book.total_chapters} Chapters
          </span>
          <Link href={bookHref}>
            <Button variant="ghost" size="sm" className="text-xs gap-1.5 hover:text-primary cursor-pointer">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Explore Book</span>
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
