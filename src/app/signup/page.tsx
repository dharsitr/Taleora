"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BookOpen,
  Mail,
  Lock,
  User,
  AtSign,
  Eye,
  EyeOff,
  AlertCircle,
  Loader2,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { AuthVisualSide } from "@/components/auth/AuthVisualSide";
import { GoogleOAuthButton } from "@/components/auth/GoogleOAuthButton";
import { validateSafeRedirect } from "@/lib/security/validation";

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get("next");
  const targetNext = (!nextParam || nextParam === "/studio")
    ? "/library"
    : nextParam;
  const next = validateSafeRedirect(targetNext, "/library");

  const [fullName, setFullName] = React.useState("");
  const [username, setUsername] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [acceptedTerms, setAcceptedTerms] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const supabase = React.useMemo(() => createClient(), []);

  const validateInputs = (): string | null => {
    if (!fullName.trim()) return "Please enter your full name.";
    if (!username.trim()) return "Please enter a username.";
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername.length < 3 || cleanUsername.length > 30) {
      return "Username must be between 3 and 30 characters long.";
    }
    if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
      return "Username can only contain letters, numbers, and underscores.";
    }
    if (!email.trim()) return "Please enter a valid email address.";
    if (password.length < 8) {
      return "Password must be at least 8 characters long.";
    }
    if (password !== confirmPassword) {
      return "Passwords do not match.";
    }
    if (!acceptedTerms) {
      return "Please accept the Terms and Conditions to create your account.";
    }
    return null;
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const validationError = validateInputs();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setLoading(true);

    try {
      const cleanUsername = username.trim().toLowerCase();
      const origin = window.location.origin;

      // Pre-check if username already exists in profiles to prevent trigger database collisions
      const { data: existingUser } = await supabase
        .from("profiles")
        .select("username")
        .ilike("username", cleanUsername)
        .maybeSingle();

      if (existingUser) {
        setErrorMessage("This username is already taken. Please choose another username.");
        setLoading(false);
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            username: cleanUsername,
            terms_accepted_at: new Date().toISOString(),
          },
          emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
        },
      });

      if (error) {
        if (
          error.message.includes("Database error saving new user") ||
          error.message.includes("duplicate key")
        ) {
          setErrorMessage("This username or email may already be in use. Please try a different username.");
        } else {
          setErrorMessage(error.message);
        }
        return;
      }

      // If Supabase has email confirmation enabled, data.session might be null
      if (data.user && !data.session) {
        router.push(`/verify-email?email=${encodeURIComponent(email.trim())}`);
      } else if (data.session) {
        router.push(next);
        router.refresh();
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to create account. Please try again.";
      setErrorMessage(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full flex items-center justify-center py-4 sm:py-8">
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Visual Panel: 3D Luxury Novella with Warm Ambient Glow */}
        <div className="lg:col-span-6 w-full">
          <AuthVisualSide
            quote="Build streaks. Save bookmarks. Experience pure, distraction-free stories."
            badgeText="Reader community"
            bookTitle="The Silken Chronicles"
          />
        </div>

        {/* Right Registration Form Panel */}
        <div className="lg:col-span-6 w-full max-w-lg mx-auto">
          <div className="rounded-md border border-border bg-card p-6 sm:p-8 flex flex-col gap-5">
            {/* Brand Header */}
            <div className="flex flex-col items-start text-left gap-1.5">
              <div className="flex items-center gap-2 mb-1">
                <div className="w-7 h-7 rounded bg-primary text-primary-foreground flex items-center justify-center">
                  <BookOpen className="w-3.5 h-3.5" />
                </div>
                <span className="font-sans text-base font-semibold tracking-tight text-foreground">
                  Taleora
                </span>
              </div>
              <h1 className="font-sans text-2xl font-semibold tracking-tight text-foreground">
                Create your account
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Discover curated books, save bookmarks, and track your reading cadence.
              </p>
            </div>

            {/* Error Notification */}
            {errorMessage && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs leading-relaxed animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Google OAuth */}
            <GoogleOAuthButton
              next={next}
              label="Continue with Google"
              onError={(msg) => setErrorMessage(msg)}
            />

            <div className="relative flex items-center">
              <div className="flex-grow border-t border-border" />
              <span className="px-2.5 text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
                or register with email
              </span>
              <div className="flex-grow border-t border-border" />
            </div>

            {/* Registration Form */}
            <form onSubmit={handleSignup} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="fullName"
                    className="text-xs font-semibold uppercase tracking-wider text-foreground/80"
                  >
                    Full Name
                  </label>
                  <Input
                    id="fullName"
                    name="fullName"
                    type="text"
                    required
                    placeholder="Elena Vance"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    icon={<User className="w-4 h-4" />}
                    className="bg-secondary/40 border-border/80 focus:border-amber-500/60 focus:bg-card h-11"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="username"
                    className="text-xs font-semibold uppercase tracking-wider text-foreground/80"
                  >
                    Username
                  </label>
                  <Input
                    id="username"
                    name="username"
                    type="text"
                    required
                    placeholder="elena_reads"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    icon={<AtSign className="w-4 h-4" />}
                    className="bg-secondary/40 border-border/80 focus:border-amber-500/60 focus:bg-card h-11"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="email"
                  className="text-xs font-semibold uppercase tracking-wider text-foreground/80"
                >
                  Email Address
                </label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  placeholder="reader@taleora.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  icon={<Mail className="w-4 h-4" />}
                  className="bg-secondary/40 border-border/80 focus:border-amber-500/60 focus:bg-card h-11"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="password"
                    className="text-xs font-semibold uppercase tracking-wider text-foreground/80"
                  >
                    Password (8+ chars)
                  </label>
                  <div className="relative flex items-center">
                    <Input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      icon={<Lock className="w-4 h-4" />}
                      className="bg-secondary/40 border-border/80 focus:border-amber-500/60 focus:bg-card pr-10 h-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="confirmPassword"
                    className="text-xs font-semibold uppercase tracking-wider text-foreground/80"
                  >
                    Confirm Password
                  </label>
                  <div className="relative flex items-center">
                    <Input
                      id="confirmPassword"
                      name="confirmPassword"
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      icon={<Lock className="w-4 h-4" />}
                      className="bg-secondary/40 border-border/80 focus:border-amber-500/60 focus:bg-card pr-10 h-11"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3 text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none"
                      aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Password Match Indicator */}
              {confirmPassword && (
                <div className="flex items-center gap-1.5 text-xs">
                  {password === confirmPassword ? (
                    <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Passwords match</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-red-500">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Passwords do not match</span>
                    </span>
                  )}
                </div>
              )}

              {/* Terms and Conditions Checkbox */}
              <label
                htmlFor="acceptTerms"
                className="flex items-start gap-2.5 p-3 rounded-xl border border-border/70 bg-secondary/30 hover:bg-secondary/50 transition-colors cursor-pointer text-xs text-muted-foreground select-none"
              >
                <input
                  id="acceptTerms"
                  name="acceptTerms"
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border accent-amber-500 cursor-pointer shrink-0"
                />
                <span className="leading-relaxed">
                  I accept the{" "}
                  <Link
                    href="/terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="text-amber-500 hover:underline font-semibold"
                  >
                    Terms and Conditions
                  </Link>
                  .
                </span>
              </label>

              <Button
                type="submit"
                size="lg"
                disabled={loading || !acceptedTerms}
                className="w-full mt-1 h-12 rounded-xl text-sm font-semibold bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-500 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-lg shadow-amber-500/25 border border-amber-400/30 gap-2 cursor-pointer transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creating Your Profile...</span>
                  </>
                ) : (
                  <>
                    <span>Create Taleora Account</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </Button>
            </form>

            {/* Sign In Link */}
            <div className="text-center pt-3 border-t border-border/70 text-xs text-muted-foreground">
              <span>Already have an account? </span>
              <Link
                href={`/login${next !== "/library" ? `?next=${encodeURIComponent(next)}` : ""}`}
                className="text-amber-600 dark:text-amber-400 font-semibold hover:underline"
              >
                Sign in
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-[calc(100vh-14rem)] items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      }
    >
      <SignupForm />
    </React.Suspense>
  );
}
