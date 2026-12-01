"use client";

import * as React from "react";
import Link from "next/link";
import {
  MessageSquare,
  Send,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Mail,
  Star,
  Bug,
  Lightbulb,
  BookOpen,
  ArrowLeft,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth/use-auth";
import { cn } from "@/lib/utils";

type FeedbackCategory = "general" | "feature" | "bug" | "content";

const CATEGORIES: {
  id: FeedbackCategory;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "general", label: "General", desc: "Overall reading experience", icon: MessageSquare },
  { id: "feature", label: "Feature Idea", desc: "Suggest new capabilities", icon: Lightbulb },
  { id: "bug", label: "Bug Report", desc: "Something isn't working", icon: Bug },
  { id: "content", label: "Stories & Catalog", desc: "Authors, genres, or curation", icon: BookOpen },
];

const TARGET_EMAIL = "taleora.offical@gmail.com";

export default function FeedbackPage() {
  const { user, profile } = useAuth();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [category, setCategory] = React.useState<FeedbackCategory>("general");
  const [subject, setSubject] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [rating, setRating] = React.useState<number>(5);

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submittedInfo, setSubmittedInfo] = React.useState<{
    message: string;
    requestId?: string;
  } | null>(null);
  const [errorState, setErrorState] = React.useState<{
    message: string;
    mailtoUrl?: string;
  } | null>(null);

  // Pre-fill authenticated user details once available
  React.useEffect(() => {
    if (user) {
      if (!name) {
        setName(
          profile?.full_name ||
            user.user_metadata?.full_name ||
            user.email?.split("@")[0] ||
            ""
        );
      }
      if (!email && user.email) {
        setEmail(user.email);
      }
    }
  }, [user, profile, name, email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorState(null);
    setSubmittedInfo(null);
    setIsSubmitting(true);

    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": `fb_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          category,
          subject: subject.trim(),
          message: message.trim(),
          rating,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setErrorState({
          message: data.message || "Could not submit feedback. Please check your entries.",
          mailtoUrl: data.mailtoUrl,
        });
        return;
      }

      setSubmittedInfo({
        message: data.message || `Your feedback was sent to ${TARGET_EMAIL}.`,
        requestId: data.requestId,
      });
      setSubject("");
      setMessage("");
    } catch {
      setErrorState({
        message: "Network error while sending feedback. Please try again.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto w-full flex flex-col gap-8 pb-16">
      {/* Back Link */}
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-amber-400 transition-colors w-fit"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Library</span>
      </Link>

      {/* Nocturnal Obsidian Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-amber-500/20 bg-[#0A0B0F] text-zinc-100 p-6 sm:p-10 shadow-2xl">
        <div className="absolute -top-20 right-0 w-96 h-96 bg-[#E28743]/15 rounded-full blur-[120px] pointer-events-none" />
        <div className="relative z-10 flex flex-col gap-3 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px] font-mono uppercase tracking-widest w-fit">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Reader &amp; Author Feedback</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50">
            Share Your{" "}
            <span className="bg-gradient-to-r from-amber-200 via-[#E28743] to-amber-200 bg-clip-text text-transparent">
              Thoughts
            </span>
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Help shape Taleora. All submissions are delivered directly to our editorial &amp; engineering inbox at{" "}
            <a
              href={`mailto:${TARGET_EMAIL}`}
              className="text-amber-400 hover:underline font-medium"
            >
              {TARGET_EMAIL}
            </a>
            .
          </p>
        </div>
      </section>

      {/* Feedback Form Card */}
      <div className="rounded-3xl border border-border/80 dark:border-white/10 bg-card/90 p-6 sm:p-8 shadow-xl">
        {submittedInfo ? (
          <div className="py-10 flex flex-col items-center text-center gap-4 animate-in fade-in">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h2 className="font-serif text-2xl font-bold text-foreground">
                Feedback Delivered
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {submittedInfo.message}
              </p>
              {submittedInfo.requestId && (
                <p className="text-[11px] font-mono text-muted-foreground/70 pt-1">
                  Reference ID: {submittedInfo.requestId}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSubmittedInfo(null)}
              className="mt-2 cursor-pointer"
            >
              Send Another Note
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            {/* Category Selector */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Topic
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={cn(
                        "p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-1",
                        active
                          ? "bg-amber-500/10 border-amber-500/50 text-foreground shadow-xs"
                          : "bg-secondary/30 border-border/70 text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                      )}
                    >
                      <div className="flex items-center gap-2 font-semibold text-xs">
                        <Icon className={cn("w-4 h-4", active ? "text-amber-500" : "text-muted-foreground")} />
                        <span>{cat.label}</span>
                      </div>
                      <span className="text-[11px] opacity-80">{cat.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Name & Email */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="feedback-name" className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  Your Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="feedback-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Elena Rostova"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="feedback-email" className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  Your Email <span className="text-rose-500">*</span>
                </label>
                <input
                  id="feedback-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="reader@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>
            </div>

            {/* Subject & Rating */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="feedback-subject" className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  Subject <span className="text-rose-500">*</span>
                </label>
                <input
                  id="feedback-subject"
                  type="text"
                  required
                  minLength={3}
                  maxLength={160}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of your feedback..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  Experience
                </span>
                <div className="h-[42px] px-3 rounded-xl border border-input bg-background flex items-center justify-between">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} stars`}
                      className="p-1 cursor-pointer transition-transform hover:scale-110"
                    >
                      <Star
                        className={cn(
                          "w-4 h-4",
                          star <= rating
                            ? "text-amber-400 fill-amber-400"
                            : "text-muted-foreground/40"
                        )}
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Message */}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="feedback-message" className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                Message <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="feedback-message"
                required
                minLength={10}
                maxLength={4000}
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell us what you love, what broke, or what we should build next..."
                className="w-full px-3.5 py-3 rounded-xl border border-input bg-background text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/40 resize-y"
              />
            </div>

            {/* Error / Mailto Fallback */}
            {errorState && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex flex-col gap-3">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorState.message}</span>
                </div>
                {errorState.mailtoUrl && (
                  <a
                    href={errorState.mailtoUrl}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold w-fit hover:bg-amber-500/25 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Open in Email App ({TARGET_EMAIL})</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {/* Footer Submit */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-border/60">
              <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-amber-500" />
                <span>Recipient: {TARGET_EMAIL}</span>
              </span>

              <Button
                type="submit"
                size="lg"
                disabled={isSubmitting}
                className="h-11 px-6 rounded-xl text-sm font-semibold bg-gradient-to-r from-[#D97736] via-[#E28743] to-[#C86628] text-zinc-950 shadow-lg shadow-amber-900/25 hover:brightness-110 gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{isSubmitting ? "Sending..." : "Send Feedback"}</span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
