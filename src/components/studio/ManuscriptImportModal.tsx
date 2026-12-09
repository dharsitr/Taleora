"use client";

import * as React from "react";
import {
  X,
  Upload,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  BookOpen,
  ArrowUp,
  ArrowDown,
  Trash2,
  Eye,
  Edit3,
  Layers,
  Save,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type {
  BookContentModel,
  ManuscriptJobState,
  NormalizedChapter,
  ReadingRenderMode,
} from "@/lib/manuscript/types";
import { parseImageMarker, parseOriginalPageMarker } from "@/components/reader/usePagePaginator";

interface ManuscriptImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

type Stage = "upload" | "processing" | "review" | "saving" | "success";

interface EditableChapter extends NormalizedChapter {
  _expanded?: boolean;
}

const ACCEPTED_EXTENSIONS = ".pdf,.docx,.epub,.txt,.md,.rtf,.odt,.html,.htm";

export function ManuscriptImportModal({
  isOpen,
  onClose,
  onSuccess,
}: ManuscriptImportModalProps) {
  const [stage, setStage] = React.useState<Stage>("upload");
  const [isDragging, setIsDragging] = React.useState(false);
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [mode, setMode] = React.useState<ReadingRenderMode>("reflowable");
  const [uploadProgress, setUploadProgress] = React.useState(0);
  const [stageMessage, setStageMessage] = React.useState("");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [duplicateTitle, setDuplicateTitle] = React.useState<string | null>(null);
  const [privateStoragePath, setPrivateStoragePath] = React.useState<string | null>(null);
  const [model, setModel] = React.useState<BookContentModel | null>(null);

  // Editable metadata & chapters
  const [title, setTitle] = React.useState("");
  const [subtitle, setSubtitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [coverDataUrl, setCoverDataUrl] = React.useState<string | null>(null);
  const [chapters, setChapters] = React.useState<EditableChapter[]>([]);
  const [activeChapterIdx, setActiveChapterIdx] = React.useState(0);
  const [previewMode, setPreviewMode] = React.useState<"edit" | "preview">("edit");
  const [savedResult, setSavedResult] = React.useState<{
    title: string;
    status: string;
    totalChapters: number;
  } | null>(null);

  const xhrRef = React.useRef<XMLHttpRequest | null>(null);
  const activeJobIdRef = React.useRef<string | null>(null);
  const pollTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const coverInputRef = React.useRef<HTMLInputElement>(null);

  const stopPolling = React.useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const resetAll = React.useCallback(() => {
    stopPolling();
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    activeJobIdRef.current = null;
    setStage("upload");
    setSelectedFile(null);
    setUploadProgress(0);
    setStageMessage("");
    setErrorMsg(null);
    setDuplicateTitle(null);
    setPrivateStoragePath(null);
    setModel(null);
    setTitle("");
    setSubtitle("");
    setDescription("");
    setCoverDataUrl(null);
    setChapters([]);
    setActiveChapterIdx(0);
    setPreviewMode("edit");
    setSavedResult(null);
  }, [stopPolling]);

  React.useEffect(() => {
    return () => stopPolling();
  }, [stopPolling]);

  if (!isOpen) return null;

  const hydrateFromModel = (m: BookContentModel) => {
    setModel(m);
    setTitle(m.metadata.title);
    setSubtitle(m.metadata.subtitle || "");
    setDescription(m.metadata.description || "");
    setCoverDataUrl(m.metadata.coverDataUrl ?? null);
    setChapters(m.chapters.map((c) => ({ ...c })));
    setActiveChapterIdx(0);
    setStage("review");
  };

  const handleCancelProcessing = async () => {
    stopPolling();
    if (xhrRef.current) {
      xhrRef.current.abort();
      xhrRef.current = null;
    }
    if (activeJobIdRef.current) {
      const jobId = activeJobIdRef.current;
      activeJobIdRef.current = null;
      await fetch(`/api/studio/manuscripts/jobs/${jobId}`, { method: "DELETE" }).catch(() => {});
    }
    setStage("upload");
    setStageMessage("");
    setErrorMsg("Upload and processing cancelled.");
  };

  const startUpload = (file: File, chosenMode: ReadingRenderMode) => {
    setSelectedFile(file);
    setErrorMsg(null);
    setDuplicateTitle(null);
    setStage("processing");
    setUploadProgress(5);
    setStageMessage(`Uploading ${file.name}...`);

    const formData = new FormData();
    formData.append("file", file);
    formData.append("mode", chosenMode);

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;

    xhr.upload.addEventListener("progress", (evt) => {
      if (evt.lengthComputable) {
        const pct = Math.min(90, Math.round((evt.loaded / evt.total) * 75) + 10);
        setUploadProgress(pct);
      }
    });

    xhr.addEventListener("load", () => {
      xhrRef.current = null;
      try {
        const data = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 400) {
          setErrorMsg(data.error || "Failed to process manuscript.");
          setStage("upload");
          return;
        }

        if (data.duplicateBookTitle) {
          setDuplicateTitle(data.duplicateBookTitle);
        }
        if (data.privateStoragePath) {
          setPrivateStoragePath(data.privateStoragePath);
        }

        if (data.status === "completed" && data.result) {
          setUploadProgress(100);
          hydrateFromModel(data.result as BookContentModel);
          return;
        }

        if (data.jobId) {
          activeJobIdRef.current = data.jobId;
          setUploadProgress(data.progressPercent || 35);
          setStageMessage(data.stageMessage || "Extracting manuscript...");

          pollTimerRef.current = setInterval(async () => {
            try {
              const res = await fetch(`/api/studio/manuscripts/jobs/${data.jobId}`);
              if (!res.ok) return;
              const job = (await res.json()) as ManuscriptJobState;
              setUploadProgress(job.progressPercent);
              setStageMessage(job.stageMessage);

              if (job.status === "completed" && job.result) {
                stopPolling();
                activeJobIdRef.current = null;
                hydrateFromModel(job.result);
              } else if (job.status === "failed" || job.status === "cancelled") {
                stopPolling();
                activeJobIdRef.current = null;
                setErrorMsg(job.error || job.stageMessage || "Processing failed.");
                setStage("upload");
              }
            } catch {
              // transient poll error; keep polling
            }
          }, 900);
        }
      } catch {
        setErrorMsg("Unexpected response from manuscript upload server.");
        setStage("upload");
      }
    });

    xhr.addEventListener("error", () => {
      xhrRef.current = null;
      setErrorMsg("Network error while uploading manuscript.");
      setStage("upload");
    });

    xhr.open("POST", "/api/studio/manuscripts/upload");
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

  const handleMoveChapter = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= chapters.length) return;
    const next = [...chapters];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    const renumbered = next.map((c, i) => ({ ...c, chapterNumber: i + 1 }));
    setChapters(renumbered);
    setActiveChapterIdx(target);
  };

  const handleRemoveChapter = (idx: number) => {
    if (chapters.length <= 1) return;
    const next = chapters
      .filter((_, i) => i !== idx)
      .map((c, i) => ({ ...c, chapterNumber: i + 1 }));
    setChapters(next);
    setActiveChapterIdx(Math.max(0, Math.min(activeChapterIdx, next.length - 1)));
  };

  const handleUpdateChapter = (idx: number, patch: Partial<EditableChapter>) => {
    setChapters((prev) =>
      prev.map((c, i) => {
        if (i !== idx) return c;
        const updated = { ...c, ...patch };
        if (patch.proseContent !== undefined) {
          const words = patch.proseContent.trim().split(/\s+/).filter(Boolean).length;
          updated.wordCount = words;
          updated.estimatedReadMinutes = Math.max(1, Math.ceil(words / 220));
        }
        return updated;
      })
    );
  };

  const handleCoverUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCoverDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBook = async (targetStatus: "draft" | "published") => {
    if (!model || chapters.length === 0) return;
    setStage("saving");
    setErrorMsg(null);

    try {
      const res = await fetch("/api/studio/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || model.metadata.title,
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          coverDataUrl,
          status: targetStatus,
          mode: model.mode,
          sourceHash: model.metadata.sourceHash,
          privateFilePath: privateStoragePath,
          sourceFormat: model.metadata.sourceFormat,
          chapters: chapters.map((ch, idx) => ({
            chapterNumber: idx + 1,
            title: ch.title.trim() || `Chapter ${idx + 1}`,
            content: ch.proseContent,
            wordCount: ch.wordCount,
            estimatedReadMinutes: ch.estimatedReadMinutes,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || "Failed to save manuscript.");
      }

      setSavedResult({
        title: data.book?.title || title,
        status: targetStatus,
        totalChapters: chapters.length,
      });
      setStage("success");
      onSuccess();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save book.");
      setStage("review");
    }
  };

  const activeChapter = chapters[activeChapterIdx] ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-md">
      <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col rounded-3xl border border-amber-500/20 bg-zinc-950 text-zinc-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-serif text-lg font-bold text-white">
                Manuscript Import Studio
              </h2>
              <p className="text-xs text-zinc-400">
                PDF, DOCX, EPUB, TXT, RTF, ODT & HTML → 3D Interactive Book
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              resetAll();
              onClose();
            }}
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-3 p-4 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {stage === "upload" && (
            <div className="space-y-6">
              {/* Reading Mode Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode("reflowable")}
                  className={cn(
                    "text-left p-4 rounded-2xl border transition-all cursor-pointer",
                    mode === "reflowable"
                      ? "border-amber-500 bg-amber-500/10"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  )}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-sm text-white">Reflowable Book</span>
                    <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                      All Formats
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Detects chapters, headings, lists & images with adjustable typography in the 3D reader.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMode("original_layout")}
                  className={cn(
                    "text-left p-4 rounded-2xl border transition-all cursor-pointer",
                    mode === "original_layout"
                      ? "border-amber-500 bg-amber-500/10"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  )}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-sm text-white">Original PDF Layout</span>
                    <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300">
                      PDF Only
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Preserves exact original PDF pages inside the interactive 3D book page-turner.
                  </p>
                </button>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0] ?? null;
                  handleFilePicked(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  "flex flex-col items-center justify-center gap-3 p-10 rounded-3xl border-2 border-dashed cursor-pointer transition-all",
                  isDragging
                    ? "border-amber-400 bg-amber-500/10"
                    : "border-zinc-700/80 bg-zinc-900/40 hover:border-amber-500/50 hover:bg-zinc-900/70"
                )}
              >
                <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Upload className="w-7 h-7" />
                </div>
                <div className="text-center space-y-1">
                  <p className="text-sm font-semibold text-white">
                    Drag & drop your manuscript here, or click to browse
                  </p>
                  <p className="text-xs text-zinc-400">
                    Supported: PDF, DOCX, EPUB, TXT, RTF, ODT, HTML (Max 35 MB)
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
            </div>
          )}

          {stage === "processing" && (
            <div className="py-12 flex flex-col items-center justify-center gap-5 text-center">
              <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
              <div className="space-y-1 max-w-md">
                <p className="text-base font-semibold text-white">
                  {selectedFile?.name || "Processing manuscript"}
                </p>
                <p className="text-xs text-zinc-400">{stageMessage || "Extracting content..."}</p>
              </div>
              <div className="w-full max-w-md h-2.5 rounded-full bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-300"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCancelProcessing}
                className="rounded-full border-zinc-700 text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel Processing
              </Button>
            </div>
          )}

          {stage === "review" && model && (
            <div className="space-y-5">
              {duplicateTitle && (
                <div className="flex items-start gap-3 p-3.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Duplicate manuscript detected: matches your existing book{" "}
                    <strong>&ldquo;{duplicateTitle}&rdquo;</strong>. You can still save this as a new draft.
                  </span>
                </div>
              )}

              {model.metadata.warnings.length > 0 && (
                <div className="p-3.5 rounded-2xl border border-sky-500/30 bg-sky-500/10 text-sky-200 text-xs space-y-1">
                  {model.metadata.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              {/* Metadata + Cover */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-2xl border border-zinc-800 bg-zinc-900/40">
                <div className="md:col-span-2 space-y-3">
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1">
                      Book Title
                    </label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1">
                        Subtitle
                      </label>
                      <input
                        value={subtitle}
                        onChange={(e) => setSubtitle(e.target.value)}
                        placeholder="Optional subtitle"
                        className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div className="flex items-end gap-2 text-xs text-zinc-400 pb-2">
                      <span className="px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-200 uppercase">
                        {model.metadata.sourceFormat}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300">
                        {model.mode === "original_layout" ? "Original Layout" : "Reflowable"}
                      </span>
                      <span>{chapters.length} ch.</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider text-zinc-400 mb-1">
                      Synopsis / Description
                    </label>
                    <textarea
                      rows={2}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Short description for readers..."
                      className="w-full px-3.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {/* Cover selector */}
                <div className="flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border border-zinc-800 bg-zinc-950/60">
                  {coverDataUrl ? (
                    <img
                      src={coverDataUrl}
                      alt="Book cover"
                      className="h-32 w-24 object-cover rounded-lg border border-zinc-700"
                    />
                  ) : (
                    <div className="h-32 w-24 rounded-lg border border-dashed border-zinc-700 flex items-center justify-center text-zinc-500">
                      <BookOpen className="w-6 h-6" />
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => coverInputRef.current?.click()}
                    className="text-xs rounded-full border-zinc-700 cursor-pointer"
                  >
                    {coverDataUrl ? "Change Cover" : "Upload Cover"}
                  </Button>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleCoverUpload(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>

              {/* Chapters Review, Reorder & Editor */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-4 space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  <div className="flex items-center justify-between text-xs text-zinc-400 px-1">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Layers className="w-3.5 h-3.5" /> Detected Chapters ({chapters.length})
                    </span>
                  </div>
                  {chapters.map((ch, idx) => (
                    <div
                      key={ch.contentId}
                      onClick={() => setActiveChapterIdx(idx)}
                      className={cn(
                        "p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2",
                        activeChapterIdx === idx
                          ? "border-amber-500 bg-amber-500/10"
                          : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
                      )}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {idx + 1}. {ch.title}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {ch.wordCount} words · ~{ch.estimatedReadMinutes} min
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveChapter(idx, -1)}
                          className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === chapters.length - 1}
                          onClick={() => handleMoveChapter(idx, 1)}
                          className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {chapters.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveChapter(idx)}
                            className="p-1 rounded hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                            title="Remove chapter"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="lg:col-span-8 p-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-3">
                  {activeChapter && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          value={activeChapter.title}
                          onChange={(e) =>
                            handleUpdateChapter(activeChapterIdx, { title: e.target.value })
                          }
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm font-semibold text-white focus:outline-none focus:border-amber-500"
                        />
                        <div className="flex items-center rounded-full border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setPreviewMode("edit")}
                            className={cn(
                              "px-3 py-1 rounded-full flex items-center gap-1 cursor-pointer",
                              previewMode === "edit" ? "bg-amber-500 text-black font-semibold" : "text-zinc-400"
                            )}
                          >
                            <Edit3 className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewMode("preview")}
                            className={cn(
                              "px-3 py-1 rounded-full flex items-center gap-1 cursor-pointer",
                              previewMode === "preview" ? "bg-amber-500 text-black font-semibold" : "text-zinc-400"
                            )}
                          >
                            <Eye className="w-3 h-3" /> Preview
                          </button>
                        </div>
                      </div>

                      {previewMode === "edit" ? (
                        <textarea
                          rows={11}
                          value={activeChapter.proseContent}
                          onChange={(e) =>
                            handleUpdateChapter(activeChapterIdx, {
                              proseContent: e.target.value,
                            })
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono leading-relaxed text-zinc-200 focus:outline-none focus:border-amber-500"
                        />
                      ) : (
                        <div className="h-[260px] overflow-y-auto p-4 rounded-xl bg-zinc-950 border border-zinc-800 space-y-3 text-sm leading-relaxed text-zinc-200 font-serif">
                          {activeChapter.proseContent.split(/\n\n+/).map((p, i) => {
                            const orig = parseOriginalPageMarker(p);
                            if (orig) {
                              return (
                                <div key={i} className="flex flex-col items-center gap-1">
                                  <img
                                    src={orig.url}
                                    alt={`Page ${orig.pageNumber}`}
                                    className="max-h-56 rounded border border-zinc-700 bg-white"
                                  />
                                  <span className="text-[11px] text-zinc-400">
                                    Original Page {orig.pageNumber}
                                  </span>
                                </div>
                              );
                            }
                            const img = parseImageMarker(p);
                            if (img) {
                              return (
                                <div key={i} className="flex flex-col items-center gap-1">
                                  <img
                                    src={img.url}
                                    alt={img.caption || "Illustration"}
                                    className="max-h-48 rounded border border-zinc-700"
                                  />
                                  {img.caption && (
                                    <span className="text-xs italic text-zinc-400">{img.caption}</span>
                                  )}
                                </div>
                              );
                            }
                            return <p key={i}>{p}</p>;
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {stage === "saving" && (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-9 h-9 text-amber-400 animate-spin" />
              <p className="text-sm text-zinc-300">Saving manuscript to your Author Studio...</p>
            </div>
          )}

          {stage === "success" && savedResult && (
            <div className="py-10 flex flex-col items-center justify-center gap-4 text-center">
              <div className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-serif font-bold text-white">
                  {savedResult.status === "draft"
                    ? "Manuscript Saved as Draft"
                    : "Manuscript Published"}
                </h3>
                <p className="text-sm text-zinc-400">
                  &ldquo;{savedResult.title}&rdquo; ({savedResult.totalChapters} chapters) is now in your Studio.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  resetAll();
                  onClose();
                }}
                className="rounded-full bg-amber-500 hover:bg-amber-400 text-black font-semibold px-6 cursor-pointer"
              >
                Return to Studio
              </Button>
            </div>
          )}
        </div>

        {/* Footer Actions in Review Stage */}
        {stage === "review" && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-zinc-800/80 bg-zinc-900/60">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetAll}
              className="rounded-full border-zinc-700 text-zinc-300 cursor-pointer"
            >
              <FileText className="w-4 h-4 mr-1.5" /> Choose Another File
            </Button>
            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSaveBook("draft")}
                className="rounded-full border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-semibold cursor-pointer"
              >
                <Save className="w-4 h-4 mr-1.5" /> Save as Draft
              </Button>
              <Button
                type="button"
                onClick={() => handleSaveBook("published")}
                className="rounded-full bg-amber-500 hover:bg-amber-400 text-black font-semibold cursor-pointer"
              >
                <Send className="w-4 h-4 mr-1.5" /> Publish Now
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
