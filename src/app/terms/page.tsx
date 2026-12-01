import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, BookOpen, Sparkles, Mail } from "lucide-react";

export const metadata = {
  title: "Terms & Conditions · Taleora",
  description:
    "Terms and Conditions governing your use of the Taleora reading platform and Author Studio.",
};

const SECTIONS = [
  {
    title: "1. Acceptance of Terms",
    body: "By creating an account or accessing Taleora, you agree to be bound by these Terms and Conditions and our community standards. If you do not agree, you may not register or use the platform.",
  },
  {
    title: "2. Reader & Author Accounts",
    body: "You are responsible for safeguarding your login credentials, enabling Two-Factor Authentication where appropriate, and ensuring that all account information you provide is accurate. Accounts may not be shared or used for automated scraping or abuse.",
  },
  {
    title: "3. Intellectual Property & Author Rights",
    body: "Authors retain full ownership and copyright over the original stories, chapters, and cover artwork they publish in Taleora's Author Studio. By publishing on Taleora, authors grant Taleora a non-exclusive license to host, format, and display their work to readers on the platform.",
  },
  {
    title: "4. Acceptable Use & Community Conduct",
    body: "You agree not to upload unlawful, plagiarized, infringing, harassing, or malicious content. Margin discussions, reviews, and highlights must remain respectful. Taleora reserves the right to moderate, unpublish, or suspend accounts that violate these guidelines.",
  },
  {
    title: "5. Offline Storage & Service Availability",
    body: "Taleora provides offline caching and reading ritual tracking on a best-effort basis. While we engineer for high reliability, uninterrupted availability is not guaranteed, and we may update or discontinue features over time.",
  },
  {
    title: "6. Privacy & Security",
    body: "Authentication, reading progress, and user data are managed securely with row-level access controls. We never sell your personal reading data. You may request account deletion or export at any time.",
  },
  {
    title: "7. Contact & Questions",
    body: "If you have questions regarding these Terms and Conditions, please reach out via our Feedback page or email taleora.offical@gmail.com.",
  },
];

export default function TermsPage() {
  return (
    <div className="max-w-4xl mx-auto w-full flex flex-col gap-8 pb-16">
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/signup"
          className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-amber-400 transition-colors w-fit"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Sign Up</span>
        </Link>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-500" />
          <span>Home</span>
        </Link>
      </div>

      {/* Nocturnal Obsidian Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-amber-500/20 bg-[#0A0B0F] text-zinc-100 p-6 sm:p-10 shadow-2xl">
        <div className="absolute -top-20 right-0 w-96 h-96 bg-[#E28743]/15 rounded-full blur-[120px] pointer-events-none" />
        <div className="relative z-10 flex flex-col gap-3 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px] font-mono uppercase tracking-widest w-fit">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span>Legal &amp; Community Charter</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-zinc-50">
            Terms &amp;{" "}
            <span className="bg-gradient-to-r from-amber-200 via-[#E28743] to-amber-200 bg-clip-text text-transparent">
              Conditions
            </span>
          </h1>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Effective Date: December 1, 2026 · Please read these terms carefully before registering a Taleora reader or author profile.
          </p>
        </div>
      </section>

      {/* Terms Body */}
      <div className="rounded-3xl border border-border/80 dark:border-white/10 bg-card/90 p-6 sm:p-10 shadow-xl space-y-7">
        {SECTIONS.map((sec) => (
          <section key={sec.title} className="space-y-2 border-b border-border/50 pb-6 last:border-none last:pb-0">
            <h2 className="font-serif text-lg sm:text-xl font-bold text-foreground flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{sec.title}</span>
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed pl-6">
              {sec.body}
            </p>
          </section>
        ))}

        <div className="pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-amber-500" />
            <span>Questions? Contact taleora.offical@gmail.com</span>
          </span>
          <Link
            href="/feedback"
            className="text-amber-500 hover:underline font-semibold"
          >
            Open Feedback Form →
          </Link>
        </div>
      </div>
    </div>
  );
}
