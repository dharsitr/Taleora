"use client";

import * as React from "react";
import Link from "next/link";
import { Upload, BookOpen, Clock, Trash2, FileText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { TempBookUploadModal } from "@/components/library/TempBookUploadModal";
import { deleteOfflineBook, getAllOfflineBooks } from "@/lib/offline/db";
import type { OfflineBook } from "@/types/offline";

export function TempReadsHomeShelf() {
  const [tempBooks, setTempBooks] = React.useState<OfflineBook[]>([]);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [nowMs, setNowMs] = React.useState(() => Date.now());

  const loadTempBooks = React.useCallback(async () => {
    try {
      const all = await getAllOfflineBooks();
      setTempBooks(all.filter((b) => Boolean(b.is_temporary)));
      setNowMs(Date.now());
    } catch {
      setTempBooks([]);
    }
  }, []);

  React.useEffect(() => {
    loadTempBooks();
    const handler = () => loadTempBooks();
    window.addEventListener("taleora-offline-storage-change", handler);
    return () => window.removeEventListener("taleora-offline-storage-change", handler);
  }, [loadTempBooks]);

  const handleRemove = async (id: string) => {
    await deleteOfflineBook(id).catch(() => {});
    await loadTempBooks();
  };

  return (
    <section className="rounded-3xl border border-amber-500/20 bg-card/80 backdrop-blur-md p-5 sm:p-7 space-y-5 shadow-lg">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-500">
            <Clock className="w-3.5 h-3.5" />
            <span>30-Day Personal Book Reader</span>
          </div>
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-foreground">
            Upload &amp; Read Your Own Book
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Drop any PDF, DOCX, EPUB, TXT, RTF, ODT, or HTML file to read it in Taleora&apos;s 3D Book Reader for 30 days.
          </p>
        </div>

        <Button
          onClick={() => setUploadOpen(true)}
          className="h-11 px-5 rounded-full bg-gradient-to-r from-[#D97736] via-[#E28743] to-[#C86628] hover:brightness-110 text-zinc-950 font-semibold gap-2 shadow-md cursor-pointer shrink-0"
        >
          <Upload className="w-4 h-4" />
          <span>Upload Book (Any Format)</span>
        </Button>
      </div>

      {tempBooks.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2 border-t border-border/60">
          {tempBooks.map((tb) => {
            const daysLeft = tb.expires_at
              ? Math.max(
                  1,
                  Math.ceil(
                    (new Date(tb.expires_at).getTime() - nowMs) / (1000 * 60 * 60 * 24)
                  )
                )
              : 30;
            return (
              <div
                key={tb.id}
                className="rounded-2xl border border-border/80 bg-background/60 p-4 flex flex-col justify-between gap-3 hover:border-amber-500/50 transition-all"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="warm"
                      className="text-[10px] uppercase tracking-wider bg-amber-500/15 text-amber-400 border-amber-500/30"
                    >
                      <FileText className="w-3 h-3 mr-1" />
                      {(tb.source_format || "BOOK").toUpperCase()} · {daysLeft}d left
                    </Badge>
                    <button
                      type="button"
                      onClick={() => handleRemove(tb.id)}
                      title="Remove temporary book"
                      className="p-1.5 rounded-full text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <h3 className="font-serif text-base font-bold text-foreground line-clamp-1">
                    {tb.title}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {tb.total_chapters} {tb.total_chapters === 1 ? "chapter" : "chapters"} ·{" "}
                    {tb.reading_mode === "original_layout" ? "Original PDF Layout" : "Reflowable"}
                  </p>
                </div>

                <Link href={`/read/${tb.slug}`}>
                  <Button
                    size="sm"
                    className="w-full rounded-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 gap-1.5 font-semibold cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Read in 3D Book</span>
                  </Button>
                </Link>
              </div>
            );
          })}
        </div>
      )}

      <TempBookUploadModal
        isOpen={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onSuccess={loadTempBooks}
      />
    </section>
  );
}
