"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { Star, Clock, BookOpen, Layers, Sparkles } from "lucide-react";
import { BookWithAuthorAndGenres } from "@/types/books";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth/use-auth";
import { LibraryActionButton } from "./LibraryActionButton";

interface BookCardProps {
  book: BookWithAuthorAndGenres;
}

export function BookCard({ book }: BookCardProps) {
  const { user } = useAuth();
  const primaryGenre = book.genres?.[0]?.name || "Story";
  const authorName = book.author?.name || "Unknown Author";

  const bookHref = `/books/${book.slug}`;

  const coverGradient =
    book.cover_gradient || "from-stone-800 via-zinc-900 to-black";

  return (
    <div className="group relative flex flex-col rounded-md border border-border bg-card overflow-hidden transition-colors hover:border-foreground/30">
      {/* Visual Cover Banner */}
      <div
        className={`h-44 w-full bg-gradient-to-br ${coverGradient} p-4 flex flex-col justify-between text-white relative overflow-hidden border-b border-border`}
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

        {/* Top bar: Genre Badge, Serial Cadence, & Library Action Toggle */}
        <div className="relative z-10 flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded bg-black/60 text-white border border-white/15 text-[10px] font-mono uppercase tracking-wider">
              {primaryGenre}
            </span>

            {book.release_schedule && book.release_schedule !== "immediate" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/60 border border-white/15 text-[10px] font-mono text-white/90">
                <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                <span className="capitalize">{book.release_schedule}</span>
              </span>
            )}
          </div>

          <LibraryActionButton
            bookId={book.id}
            bookTitle={book.title}
            iconOnly
          />
        </div>

        {/* Cover Title & Author */}
        <div className="relative z-10">
          <Link href={bookHref} className="block focus:outline-hidden">
            <h3 className="font-serif text-base font-semibold leading-snug line-clamp-2 text-white group-hover:underline">
              {book.title}
            </h3>
          </Link>
          <p className="text-[11px] text-white/80 line-clamp-1 mt-0.5">
            {authorName}
          </p>
        </div>
      </div>

      {/* Card Body */}
      <div className="flex-1 flex flex-col p-4 gap-2.5">
        {/* Rating & Read time */}
        <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
          <div className="flex items-center gap-1 text-foreground">
            <Star className="w-3 h-3 fill-foreground" />
            <span>{(book.average_rating ?? 5.0).toFixed(1)}</span>
            <span className="text-muted-foreground">
              ({book.ratings_count ?? 0})
            </span>
          </div>
          <span>{book.estimated_read_time_minutes}M READ</span>
        </div>

        {/* Synopsis Excerpt */}
        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
          {book.description || book.subtitle || "A captivating literary story in Taleora."}
        </p>

        {/* Genres & Chapter metadata */}
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-2">
          {book.genres?.slice(0, 2).map((genre) => (
            <span
              key={genre.id}
              className="text-[10px] px-2 py-0.5 rounded-md bg-secondary text-secondary-foreground"
            >
              {genre.name}
            </span>
          ))}
          <span className="text-[10px] text-muted-foreground ml-auto flex items-center gap-1">
            <Layers className="w-3 h-3" />
            <span>{book.total_chapters} chs</span>
          </span>
        </div>

        {/* Card CTA: Read / Book Details */}
        <div className="pt-3 border-t border-border/60 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {book.trending ? (
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold text-[11px]">
                <Sparkles className="w-3 h-3 text-amber-500" />
                Trending Serial
              </span>
            ) : book.featured ? (
              <span className="inline-flex items-center gap-1 text-primary font-semibold text-[11px]">
                <Sparkles className="w-3 h-3 text-primary" />
                Featured Serial
              </span>
            ) : (
              <span className="text-[11px] font-medium text-muted-foreground/80">Published</span>
            )}
          </span>

          <Link href={bookHref}>
            <Button
              variant="ghost"
              size="sm"
              className="text-xs gap-1.5 hover:text-primary hover:bg-primary/10 cursor-pointer font-medium"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Explore Book</span>
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
