"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Upload,
  BookOpen,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { saveOfflineBook } from "@/lib/offline/db";
import { processPdfInBrowser } from "@/lib/manuscript/client-pdf";
import type { BookContentModel, ReadingRenderMode } from "@/lib/manuscript/types";
import type { OfflineBook, OfflineChapter } from "@/types/offline";

interface TempBookUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const ACCEPTED_EXTENSIONS = ".pdf,.docx,.epub,.txt,.md,.rtf,.odt,.html,.htm";

export function TempBookUploadModal({
  isOpen,
  onClose,
  onSuccess,
}: TempBookUploadModalProps) {
  const router = useRouter();
  const [stage, setStage] = React.useState<"upload" | "processing" | "ready">("upload");
  const [isDragging, setIsDragging] = React.useState(false);
  const [mode, setMode] = React.useState<ReadingRenderMode>("reflowable");
  const [progress, setProgress] = React.useState(0);
  const [fileName, setFileName] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [createdBook, setCreatedBook] = React.useState<{
    slug: string;
    title: string;
    chaptersCount: number;
    expiresAt: string;
  } | null>(null);

  const xhrRef = React.useRef<XMLHttpRequest | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const resetAll = React.useCallback(() => {
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    setStage("upload");
    setProgress(0);
    setFileName("");
    setErrorMsg(null);
    setCreatedBook(null);
  }, []);

  if (!isOpen) return null;

  const handleCancel = () => {
    resetAll();
    onClose();
  };

  const saveModelToOfflineLibrary = async (
    model: BookContentModel,
    expiresAt: string
  ) => {
    const hasReadableContent = model.chapters.some(
      (ch) =>
        (ch.wordCount && ch.wordCount > 0) ||
        (ch.proseContent && ch.proseContent.trim().length > 0) ||
        (ch.blocks &&
          ch.blocks.some(
            (b) => b.type === "image" || (b.text && b.text.trim().length > 0)
          ))
    );

    if (!hasReadableContent) {
      setErrorMsg(
        "No readable text or pages could be extracted from this file."
      );
      setStage("upload");
      return;
    }

    const uid =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 12)
        : Math.random().toString(36).slice(2, 14);

    const bookId = `temp-${uid}`;
    const bookSlug = `temp-${uid}`;

    const chapters: OfflineChapter[] = model.chapters.map((ch, idx) => ({
      id: `${bookId}-ch-${idx + 1}`,
      book_id: bookId,
      chapter_number: ch.chapterNumber || idx + 1,
      title: ch.title || `Chapter ${idx + 1}`,
      slug: ch.slug || `chapter-${idx + 1}`,
      content: ch.proseContent,
      word_count: ch.wordCount,
      estimated_read_minutes: ch.estimatedReadMinutes,
    }));

    const totalBytes = chapters.reduce((sum, c) => sum + c.content.length, 0);

    const offlineBook: OfflineBook = {
      id: bookId,
      title: model.metadata.title,
      slug: bookSlug,
      subtitle: model.metadata.subtitle || null,
      description:
        model.metadata.description ||
        `Temporary personal ${model.metadata.sourceFormat.toUpperCase()} book (available for 30 days).`,
      cover_image_url: null,
      cover_gradient: "from-amber-800 via-stone-900 to-zinc-950",
      cover_data_url: model.metadata.coverDataUrl ?? null,
      author: {
        id: "personal-upload",
        name: model.metadata.authorName || "Personal Upload",
        slug: "personal-upload",
        avatar_url: null,
      },
      genres: [
        {
          id: "temp-read",
          name: "30-Day Read",
          slug: "temp-read",
        },
      ],
      total_chapters: chapters.length,
      downloaded_at: new Date().toISOString(),
      size_bytes: totalBytes,
      status: "ready",
      is_temporary: true,
      expires_at: expiresAt,
      source_format: model.metadata.sourceFormat,
      reading_mode: model.mode,
    };

    await saveOfflineBook(offlineBook, chapters);
    setProgress(100);
    setCreatedBook({
      slug: bookSlug,
      title: offlineBook.title,
      chaptersCount: chapters.length,
      expiresAt,
    });
    setStage("ready");
    onSuccess();
  };

  const startUpload = async (file: File, chosenMode: ReadingRenderMode) => {
    setFileName(file.name);
    setErrorMsg(null);
    setStage("processing");
    setProgress(10);

    const defaultExpiresAt = new Date(
      Date.now() + 30 * 24 * 60 * 60 * 1000
    ).toISOString();

    // Process PDFs directly in the browser using pdfjs-dist (supports illustrated/image-only PDFs & bypasses serverless size limits)
    if (file.name.toLowerCase().endsWith(".pdf")) {
      try {
        const model = await processPdfInBrowser(file, chosenMode, (pct) => {
          setProgress(pct);
        });
        await saveModelToOfflineLibrary(model, defaultExpiresAt);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not process this PDF in your browser."
        );
        setStage("upload");
      }
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("mode", chosenMode);

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;

    xhr.upload.addEventListener("progress", (evt) => {
      if (evt.lengthComputable) {
        setProgress(Math.min(85, Math.round((evt.loaded / evt.total) * 70) + 10));
      }
    });

    xhr.addEventListener("load", async () => {
      xhrRef.current = null;
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 400 || !data.result) {
          setErrorMsg(data.error || "Failed to process book for reading.");
          setStage("upload");
          return;
        }

        const model = data.result as BookContentModel;
        const expiresAt =
          typeof data.expiresAt === "string" ? data.expiresAt : defaultExpiresAt;
        await saveModelToOfflineLibrary(model, expiresAt);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Could not save temporary book.");
        setStage("upload");
      }
    });

    xhr.addEventListener("error", () => {
      xhrRef.current = null;
      setErrorMsg("Network error while uploading book.");
      setStage("upload");
    });

    xhr.open("POST", "/api/library/temp-upload");
    xhr.send(formData);
  };

  const handleFilePicked = (file: File | null) => {
    if (!file) return;
    const isPdf = file.name.toLowerCase().endsWith(".pdf");
    const effectiveMode = isPdf ? mode : "reflowable";
    if (!isPdf && mode === "original_layout") {
      setMode("reflowable");
    }
    startUpload(file, effectiveMode);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <div className="relative w-full max-w-xl rounded-3xl border border-amber-500/20 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-serif text-base font-bold text-white">
                Upload Temporary Book (30 Days)
              </h2>
              <p className="text-xs text-zinc-400">
                Read privately in Taleora&apos;s 3D Book Reader — auto-expires after 30 days
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {stage === "upload" && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setMode("reflowable")}
                  className={cn(
                    "text-left p-3.5 rounded-2xl border transition-all cursor-pointer",
                    mode === "reflowable"
                      ? "border-amber-500 bg-amber-500/10"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  )}
                >
                  <p className="text-xs font-semibold text-white">Reflowable Book</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Adjustable fonts, margins & 3D page turns
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setMode("original_layout")}
                  className={cn(
                    "text-left p-3.5 rounded-2xl border transition-all cursor-pointer",
                    mode === "original_layout"
                      ? "border-amber-500 bg-amber-500/10"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  )}
                >
                  <p className="text-xs font-semibold text-white">Original PDF Layout</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Exact PDF pages inside the 3D book
                  </p>
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFilePicked(e.dataTransfer.files?.[0] ?? null);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  "flex flex-col items-center justify-center gap-3 p-8 rounded-2xl border-2 border-dashed cursor-pointer transition-all",
                  isDragging
                    ? "border-amber-400 bg-amber-500/10"
                    : "border-zinc-700 bg-zinc-900/40 hover:border-amber-500/50"
                )}
              >
                <Upload className="w-7 h-7 text-amber-400" />
                <div className="text-center">
                  <p className="text-sm font-semibold text-white">
                    Drop your book here or click to browse
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">
                    PDF, DOCX, EPUB, TXT, RTF, ODT, HTML
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_EXTENSIONS}
                  className="hidden"
                  onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
                />
              </div>
            </>
          )}

          {stage === "processing" && (
            <div className="py-8 flex flex-col items-center gap-4 text-center">
              <Loader2 className="w-9 h-9 text-amber-400 animate-spin" />
              <div>
                <p className="text-sm font-semibold text-white">{fileName}</p>
                <p className="text-xs text-zinc-400 mt-1">
                  Preparing chapters for the 3D Book Reader...
                </p>
              </div>
              <div className="w-full max-w-xs h-2 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancel}
                className="rounded-full border-zinc-700 text-zinc-300 cursor-pointer"
              >
                Cancel
              </Button>
            </div>
          )}

          {stage === "ready" && createdBook && (
            <div className="py-6 flex flex-col items-center gap-4 text-center">
              <div className="w-12 h-12 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h3 className="font-serif text-lg font-bold text-white">
                  {createdBook.title}
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  {createdBook.chaptersCount} chapter(s) ready · Expires in 30 days (
                  {new Date(createdBook.expiresAt).toLocaleDateString()})
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    resetAll();
                    onClose();
                  }}
                  className="rounded-full border-zinc-700 text-zinc-200 cursor-pointer"
                >
                  Stay in Library
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const slug = createdBook.slug;
                    resetAll();
                    onClose();
                    router.push(`/read/${slug}`);
                  }}
                  className="rounded-full bg-amber-500 hover:bg-amber-400 text-black font-semibold gap-1.5 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Open 3D Book</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
