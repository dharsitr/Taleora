"use client";

import * as React from "react";
import { Search, X, Sparkles, Compass, Tag, Layers, SlidersHorizontal, BookOpen } from "lucide-react";
import { GenreWithCount } from "@/types/books";

interface DiscoverHeroProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedTag: string | null;
  onTagSelect: (tag: string | null) => void;
  featuredTags?: string[];
  genres?: GenreWithCount[];
  selectedGenre?: string;
  onGenreChange?: (slug: string) => void;
}

const DEFAULT_FEATURED_TAGS = [
  "gothic",
  "mystery",
  "romance",
  "philosophy",
  "celestial",
  "steampunk",
  "adventure",
];

export function DiscoverHero({
  searchQuery,
  onSearchChange,
  selectedTag,
  onTagSelect,
  featuredTags = DEFAULT_FEATURED_TAGS,
  genres = [],
  selectedGenre = "all",
  onGenreChange,
}: DiscoverHeroProps) {
  return (
    <div className="rounded-md border border-border bg-card p-6 sm:p-8">
      <div className="max-w-4xl flex flex-col gap-5">
        {/* Category Header */}
        <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-secondary border border-border text-muted-foreground text-[11px] font-mono uppercase tracking-widest self-start">
          <span className="w-1.5 h-1.5 rounded-full bg-accent" />
          <span>Catalog Archive</span>
        </div>

        {/* Hero Headings */}
        <div className="flex flex-col gap-2">
          <h1 className="font-sans text-3xl sm:text-4xl font-semibold tracking-tight text-foreground leading-[1.12]">
            Discover{" "}
            <span className="font-serif italic font-normal">
              the catalog.
            </span>
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
            Browse novels, serialized fiction, and short-form essays by genre, author, or theme.
          </p>
        </div>

        {/* Search Bar */}
        <div className="relative max-w-2xl">
          <div className="relative flex items-center bg-background focus-within:bg-card border border-border focus-within:border-foreground/40 rounded transition-colors">
            <Search className="w-4 h-4 text-muted-foreground ml-3.5 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search titles, authors, or genres..."
              className="h-11 pl-3 pr-10 text-sm bg-transparent border-none focus:outline-none text-foreground placeholder:text-muted-foreground w-full font-sans"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 rounded transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Genre Filter Tabs */}
        {onGenreChange && (
          <div className="flex flex-col gap-2 pt-1">
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Genres
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onGenreChange("all")}
                className={`px-3 py-1 rounded text-xs transition-colors cursor-pointer ${
                  selectedGenre === "all"
                    ? "font-medium bg-primary text-primary-foreground"
                    : "font-medium bg-background hover:bg-secondary text-muted-foreground hover:text-foreground border border-border"
                }`}
              >
                All Stories
              </button>

              {genres.map((g) => {
                const isSelected = selectedGenre === g.slug;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onGenreChange(isSelected ? "all" : g.slug)}
                    className={`px-3 py-1 rounded text-xs transition-colors cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? "font-medium bg-primary text-primary-foreground"
                        : "font-medium bg-background hover:bg-secondary text-muted-foreground hover:text-foreground border border-border"
                    }`}
                  >
                    <span>{g.name}</span>
                    {g.bookCount > 0 && (
                      <span className="text-[10px] opacity-75 font-mono">
                        {g.bookCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Popular Tags Row */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 text-xs text-muted-foreground border-t border-border">
          <span className="text-[10px] font-mono uppercase tracking-widest mr-1">
            Themes:
          </span>

          {featuredTags.map((tag) => {
            const isSelected = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => onTagSelect(isSelected ? null : tag)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-primary text-primary-foreground font-medium"
                    : "bg-background hover:bg-secondary text-muted-foreground hover:text-foreground border border-border"
                }`}
              >
                #{tag}
              </button>
            );
          })}

          {selectedTag && (
            <button
              type="button"
              onClick={() => onTagSelect(null)}
              className="text-[11px] underline text-accent ml-1 cursor-pointer font-mono"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
