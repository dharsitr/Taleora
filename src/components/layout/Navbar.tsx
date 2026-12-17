"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, usePathname } from "next/navigation";
import {
  BookOpen,
  Search,
  Flame,
  Bell,
  Menu,
  LogOut,
  Settings,
  Library,
  Target,
  ChevronDown,
  Feather,
  HardDrive,
  ShieldAlert,
  User,
  Pencil,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth/use-auth";
import { getUserLiveStreak } from "@/lib/stats/queries";
import { NotificationBell } from "@/components/social";
import { PwaInstallButton } from "@/components/pwa/PwaInstallButton";
import { ProfileModal } from "@/components/profile/ProfileModal";

interface NavbarProps {
  onOpenMobileMenu?: () => void;
}

export function Navbar({ onOpenMobileMenu }: NavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [searchQuery, setSearchQuery] = React.useState("");
  const [dropdownOpen, setDropdownOpen] = React.useState(false);
  const [profileModalOpen, setProfileModalOpen] = React.useState(false);
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  const { user, profile, signOut, isLoading } = useAuth();
  const [liveStreak, setLiveStreak] = React.useState<number>(0);

  React.useEffect(() => {
    if (!user) {
      setLiveStreak(0);
      return;
    }
    let mounted = true;
    getUserLiveStreak(user.id)
      .then((s) => {
        if (mounted) setLiveStreak(s);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [user, pathname]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/discover?q=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      router.push("/discover");
    }
  };

  // Close dropdown when clicking outside
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const displayName =
    profile?.full_name || user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Reader";
  const avatarUrl = profile?.avatar_url || user?.user_metadata?.avatar_url || null;
  const initials = displayName
    .split(" ")
    .map((n: string) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const streakDays = liveStreak;

  const navItems = [
    { label: "Discover", href: "/discover" },
    { label: "Library", href: "/library" },
    { label: "Goals", href: "/goals" },
    { label: "Studio", href: "/studio" },
    { label: "Feedback", href: "/feedback" },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-border bg-card">
        <div className="w-full h-14 px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Left: Mobile Menu Trigger & Taleora Wordmark */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="md:hidden flex items-center justify-center w-8 h-8 rounded border border-border text-foreground hover:bg-secondary cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            <Link
              href="/"
              className="group flex items-center gap-2.5 focus:outline-none"
            >
              <div className="flex items-center justify-center w-7 h-7 rounded bg-primary text-primary-foreground shrink-0">
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <span className="font-sans text-base font-semibold tracking-tight text-foreground">
                Taleora
              </span>
            </Link>
          </div>

          {/* Center: Minimalist Search Bar */}
          <div className="flex-1 max-w-md hidden sm:flex items-center">
            <form
              onSubmit={handleSearch}
              className="flex items-center bg-background hover:bg-secondary/50 focus-within:bg-card border border-border focus-within:border-foreground/40 rounded h-8 px-3 transition-colors w-full"
            >
              <Search className="w-3.5 h-3.5 text-muted-foreground mr-2 shrink-0" />
              <input
                type="text"
                placeholder="Search catalog by title, author, or genre..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="text-xs bg-transparent border-none focus:outline-none text-foreground placeholder:text-muted-foreground w-full font-sans"
              />
              <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground bg-secondary border border-border rounded shrink-0">
                ⌘K
              </kbd>
            </form>
          </div>

          {/* Right: Unified Action Dock */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />

            {isLoading ? (
              <div className="w-8 h-8 rounded bg-secondary animate-pulse" />
            ) : user ? (
              <>
                {/* Reading Streak Indicator */}
                <div
                  title={`${streakDays} Day Reading Streak`}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded bg-secondary border border-border text-foreground text-xs font-mono cursor-default"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                  <span>{streakDays}d</span>
                </div>

                {/* Notification Bell */}
                <NotificationBell />

                {/* User Avatar & Dropdown */}
                <div className="relative" ref={dropdownRef}>
                  <button
                    type="button"
                    onClick={() => setDropdownOpen(!dropdownOpen)}
                    className="flex items-center gap-2 p-1 pl-1.5 pr-2 rounded hover:bg-secondary border border-transparent hover:border-border transition-colors cursor-pointer focus:outline-none"
                    aria-expanded={dropdownOpen}
                    aria-haspopup="true"
                  >
                    <div className="w-7 h-7 rounded border border-border relative overflow-hidden bg-secondary flex items-center justify-center text-[11px] font-mono font-semibold text-foreground shrink-0">
                      {avatarUrl ? (
                        <Image
                          src={avatarUrl}
                          alt={displayName}
                          fill
                          sizes="28px"
                          unoptimized={!avatarUrl.includes(".supabase.co") && !avatarUrl.startsWith("/")}
                          className="object-cover"
                        />
                      ) : (
                        <span>{initials}</span>
                      )}
                    </div>
                    <span className="text-xs font-medium text-foreground hidden sm:inline max-w-[100px] truncate">
                      {displayName}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground hidden sm:inline" />
                  </button>

                  {/* Structural Dropdown Menu */}
                  {dropdownOpen && (
                    <div className="absolute right-0 mt-2 w-64 rounded-md border border-border bg-card p-2 shadow-lg z-50">
                      <div className="p-2.5 rounded bg-secondary/60 border border-border flex flex-col gap-2 mb-1.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded border border-border relative overflow-hidden bg-secondary flex items-center justify-center text-xs font-mono font-semibold text-foreground shrink-0">
                            {avatarUrl ? (
                              <Image
                                src={avatarUrl}
                                alt={displayName}
                                fill
                                sizes="36px"
                                unoptimized={!avatarUrl.includes(".supabase.co") && !avatarUrl.startsWith("/")}
                                className="object-cover"
                              />
                            ) : (
                              <span>{initials}</span>
                            )}
                          </div>
                          <div className="flex flex-col min-w-0 flex-1">
                            <p className="text-xs font-semibold text-foreground truncate">
                              {displayName}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate font-mono">
                              {profile?.username ? `@${profile.username}` : user.email}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setDropdownOpen(false);
                            setProfileModalOpen(true);
                          }}
                          className="flex items-center justify-center gap-1.5 w-full py-1 px-2.5 rounded bg-card hover:bg-secondary border border-border text-xs font-medium text-foreground transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-muted-foreground" />
                          <span>Edit Profile</span>
                        </button>
                      </div>

                      <div className="flex flex-col gap-0.5">
                        {(profile?.role === "admin" || profile?.role === "moderator") && (
                          <Link
                            href="/admin"
                            prefetch={true}
                            onClick={() => setDropdownOpen(false)}
                            className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Admin Workspace</span>
                          </Link>
                        )}

                        <Link
                          href="/studio"
                          prefetch={true}
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-medium text-foreground hover:bg-secondary transition-colors"
                        >
                          <Feather className="w-3.5 h-3.5 text-accent" />
                          <span>Author Studio</span>
                        </Link>

                        <Link
                          href="/library"
                          prefetch={true}
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        >
                          <Library className="w-3.5 h-3.5" />
                          <span>My Library</span>
                        </Link>

                        <Link
                          href="/goals"
                          prefetch={true}
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        >
                          <Target className="w-3.5 h-3.5" />
                          <span>Reading Goals</span>
                        </Link>

                        <Link
                          href="/settings"
                          prefetch={true}
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          <span>Preferences</span>
                        </Link>

                        <Link
                          href="/offline"
                          prefetch={true}
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        >
                          <HardDrive className="w-3.5 h-3.5" />
                          <span>Offline Stories</span>
                        </Link>

                        <Link
                          href="/notifications"
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                        >
                          <Bell className="w-3.5 h-3.5" />
                          <span>All Notifications</span>
                        </Link>

                        <div className="border-t border-border my-1" />

                        <button
                          type="button"
                          onClick={() => {
                            setDropdownOpen(false);
                            signOut();
                          }}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded text-xs text-destructive hover:bg-destructive/10 transition-colors w-full text-left cursor-pointer font-medium"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <PwaInstallButton size="sm" className="hidden sm:inline-flex" />
                <Link href="/login" prefetch={true}>
                  <Button size="sm" className="h-8 px-3.5 text-xs">
                    Sign In
                  </Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Profile Customization Modal */}
      <ProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
      />
    </>
  );
}

