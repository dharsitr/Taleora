import { createClient } from "@/lib/supabase/client";
import {
  ReadingSessionRow,
  ReadingGoalRow,
  AchievementRow,
  UserAchievementRow,
  AchievementWithProgress,
  DailyActivityStat,
  MonthlyActivityStat,
  GenreStat,
  ReadingInsight,
  ReadingHistoryItem,
  ReadingSummaryStats,
  UserStatsPayload,
  TimeOfDaySlot,
} from "@/types/stats";

export const DEFAULT_GOALS: Omit<ReadingGoalRow, "id" | "user_id" | "created_at" | "updated_at"> = {
  daily_minutes_goal: 15,
  weekly_days_goal: 5,
  annual_books_goal: 12,
};

/**
 * Record or increment a reading session in Supabase.
 */
export async function recordReadingSession(input: {
  userId: string;
  bookId: string;
  chapterId?: string | null;
  durationSeconds: number;
  pagesRead: number;
}): Promise<ReadingSessionRow | null> {
  const supabase = createClient();
  const today = new Date().toISOString().split("T")[0];

  try {
    const { data, error } = await supabase
      .from("reading_sessions")
      .insert({
        user_id: input.userId,
        book_id: input.bookId,
        chapter_id: input.chapterId || null,
        duration_seconds: Math.max(1, Math.round(input.durationSeconds)),
        pages_read: Math.max(0, input.pagesRead),
        session_date: today,
        started_at: new Date(Date.now() - input.durationSeconds * 1000).toISOString(),
        ended_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      console.error("Error recording reading session:", error);
      return null;
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("reading-session-recorded"));
    }

    return data as ReadingSessionRow;
  } catch (err) {
    console.error("Failed to record reading session:", err);
    return null;
  }
}

/**
 * Get user reading goals or return zero defaults if not yet set by the user.
 */
export async function getUserReadingGoal(userId: string): Promise<ReadingGoalRow> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from("reading_goals")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !data) {
    return {
      id: "default",
      user_id: userId,
      daily_minutes_goal: 0,
      weekly_days_goal: 0,
      annual_books_goal: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  return data as ReadingGoalRow;
}

/**
 * Update user reading goals.
 */
export async function updateUserReadingGoal(
  userId: string,
  goals: {
    dailyMinutes?: number;
    weeklyDays?: number;
    annualBooks?: number;
  }
): Promise<ReadingGoalRow | null> {
  const supabase = createClient();

  const payload = {
    user_id: userId,
    updated_at: new Date().toISOString(),
    ...(goals.dailyMinutes !== undefined ? { daily_minutes_goal: goals.dailyMinutes } : {}),
    ...(goals.weeklyDays !== undefined ? { weekly_days_goal: goals.weeklyDays } : {}),
    ...(goals.annualBooks !== undefined ? { annual_books_goal: goals.annualBooks } : {}),
  };

  const { data, error } = await supabase
    .from("reading_goals")
    .upsert(payload, { onConflict: "user_id" })
    .select()
    .single();

  if (error) {
    console.error("Error updating reading goals:", error);
    return null;
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("reading-goals-updated", { detail: data }));
  }

  return data as ReadingGoalRow;
}

/**
 * Helper to compute consecutive day streaks from a list of date strings (YYYY-MM-DD).
 * Strict Rule:
 * - If the user has not read today AND has not read yesterday -> streak is 0.
 * - If user read only today (1 day) -> streak is 0 (first day starting the ritual).
 * - If user read today AND yesterday (2 consecutive days) -> streak is 1.
 * - If user read 3 consecutive days -> streak is 2.
 * Streak increments by 1 for each consecutive day completed beyond the starting day!
 */
export function calculateStreaks(dates: string[]): { currentStreak: number; longestStreak: number } {
  if (!dates || dates.length === 0) return { currentStreak: 0, longestStreak: 0 };

  // Deduplicate and sort descending (most recent first)
  const uniqueSortedDates = Array.from(new Set(dates)).sort().reverse();

  // Local calendar date strings
  const now = new Date();
  const formatYmd = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const todayStr = formatYmd(now);
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayStr = formatYmd(yesterdayDate);

  const hasReadToday = uniqueSortedDates.includes(todayStr);
  const hasReadYesterday = uniqueSortedDates.includes(yesterdayStr);

  // Count consecutive active days leading up to today/yesterday
  let consecutiveDays = 0;
  if (hasReadToday || hasReadYesterday) {
    const checkDate = hasReadToday ? new Date(now) : yesterdayDate;

    while (true) {
      const checkStr = formatYmd(checkDate);
      if (uniqueSortedDates.includes(checkStr)) {
        consecutiveDays++;
        checkDate.setDate(checkDate.getDate() - 1);
      } else {
        break;
      }
    }
  }

  // Streak definition:
  // 0 or 1 active day = 0 streak
  // 2 consecutive days = 1 streak
  // N consecutive days = N - 1 streak
  const currentStreak = Math.max(0, consecutiveDays - 1);

  // Compute historical longest streak across all recorded activity
  let longestConsecutive = 0;
  let running = 0;
  let prevDate: Date | null = null;

  for (let i = 0; i < uniqueSortedDates.length; i++) {
    const parts = uniqueSortedDates[i].split("-").map(Number);
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));

    if (!prevDate) {
      running = 1;
    } else {
      const diffMs = prevDate.getTime() - d.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays === 1) {
        running++;
      } else {
        running = 1;
      }
    }
    if (running > longestConsecutive) {
      longestConsecutive = running;
    }
    prevDate = d;
  }

  const longestStreak = Math.max(currentStreak, Math.max(0, longestConsecutive - 1));

  return { currentStreak, longestStreak };
}

/**
 * Lightweight live streak fetcher for Navbar and headers.
 */
export async function getUserLiveStreak(userId: string): Promise<number> {
  const supabase = createClient();
  const [sessionsRes, progressRes] = await Promise.all([
    supabase.from("reading_sessions").select("session_date").eq("user_id", userId),
    supabase.from("reading_progress").select("last_read_at").eq("user_id", userId),
  ]);

  const formatLocalYmd = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const dates = [
    ...(sessionsRes.data || []).map((s) => s.session_date),
    ...(progressRes.data || []).map((p) =>
      p.last_read_at ? formatLocalYmd(new Date(p.last_read_at)) : ""
    ),
  ].filter(Boolean);

  return calculateStreaks(dates).currentStreak;
}

/**
 * Fetch and aggregate comprehensive user reading statistics and gamification progress.
 */
export async function getUserReadingStats(userId: string): Promise<UserStatsPayload> {
  const supabase = createClient();

  // 1. Fetch reading progress
  const { data: progressRows, error: progressError } = await supabase
    .from("reading_progress")
    .select(`
      *,
      book:books (
        id,
        title,
        slug,
        cover_image_url,
        total_chapters,
        author:authors (name),
        genres:book_genres (
          genre:genres (id, name, slug)
        )
      ),
      current_chapter:chapters (
        id,
        chapter_number,
        title,
        estimated_read_minutes
      )
    `)
    .eq("user_id", userId)
    .order("last_read_at", { ascending: false });

  if (progressError) {
    console.error("Error loading reading progress for stats:", progressError);
  }

  // 2. Fetch reading sessions
  const { data: sessionRows, error: sessionError } = await supabase
    .from("reading_sessions")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (sessionError) {
    console.error("Error loading reading sessions for stats:", sessionError);
  }

  // 3. Fetch goals
  const goals = await getUserReadingGoal(userId);

  // 4. Fetch achievements catalogue & user achievements
  const [achievementsRes, userAchievementsRes, highlightsRes, bookmarksRes] = await Promise.all([
    supabase.from("achievements").select("*").order("order_index", { ascending: true }),
    supabase.from("user_achievements").select("*").eq("user_id", userId),
    supabase.from("highlights").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("bookmarks").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);

  const allAchievements = (achievementsRes.data as unknown as AchievementRow[]) || [];
  const userAchievements = (userAchievementsRes.data as unknown as UserAchievementRow[]) || [];
  const totalAnnotations = (highlightsRes.count || 0) + (bookmarksRes.count || 0);

  const sessions: ReadingSessionRow[] = sessionRows || [];
  const progressList = progressRows || [];

  // Local calendar YYYY-MM-DD formatter
  const formatLocalYmd = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  // Date constants
  const todayStr = formatLocalYmd(new Date());

  // A. Total Books Completed
  const completedBooks = progressList.filter((p) => p.is_completed || Number(p.progress_percentage) >= 100);
  const totalBooksCompleted = completedBooks.length;

  // B. Total Chapters Read
  let totalChaptersRead = 0;
  progressList.forEach((p) => {
    const totalCh = p.book?.total_chapters || 1;
    const progressFrac = Math.min(100, Number(p.progress_percentage || 0)) / 100;
    totalChaptersRead += Math.max(0, Math.round(totalCh * progressFrac));
  });

  // C. Total Pages Read (strictly from real recorded reading sessions)
  const totalPagesRead = sessions.reduce((acc, s) => acc + (s.pages_read || 0), 0);

  // D. Total Reading Time in minutes (strictly from real recorded reading sessions)
  const totalMinutesRead = Math.round(
    sessions.reduce((acc, s) => acc + (s.duration_seconds || 0), 0) / 60
  );

  // E. Today Minutes Read
  const todaySessions = sessions.filter((s) => s.session_date === todayStr);
  const todayMinutesRead = Math.round(
    todaySessions.reduce((acc, s) => acc + (s.duration_seconds || 0), 0) / 60
  );

  // F. Streaks
  const activityDates: string[] = [
    ...sessions.map((s) => s.session_date),
    ...progressList.map((p) => p.last_read_at ? formatLocalYmd(new Date(p.last_read_at)) : ""),
  ].filter(Boolean);

  const { currentStreak, longestStreak } = calculateStreaks(activityDates);

  // G. Past 7 Days Daily Activity
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dailyActivity: DailyActivityStat[] = [];

  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateStr = formatLocalYmd(d);
    const dayName = dayNames[d.getDay()];

    const daySessions = sessions.filter((s) => s.session_date === dateStr);
    const minutes = Math.round(daySessions.reduce((acc, s) => acc + (s.duration_seconds || 0), 0) / 60);
    const pages = daySessions.reduce((acc, s) => acc + (s.pages_read || 0), 0);

    dailyActivity.push({
      date: dateStr,
      dayName,
      minutes,
      pages,
    });
  }


  // H. Past 6 Months Activity
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthlyActivity: MonthlyActivityStat[] = [];

  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    const yearMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const monthName = monthNames[d.getMonth()];

    const monthSessions = sessions.filter((s) => s.session_date && s.session_date.startsWith(yearMonth));
    const minutes = Math.round(monthSessions.reduce((acc, s) => acc + (s.duration_seconds || 0), 0) / 60);

    const booksCompletedInMonth = completedBooks.filter((b) => {
      const completedDate = b.completed_at || b.updated_at;
      return completedDate && completedDate.startsWith(yearMonth);
    }).length;

    monthlyActivity.push({
      month: yearMonth,
      monthName,
      minutes,
      booksCompleted: booksCompletedInMonth,
    });
  }


  // I. Favorite Genres Breakdown
  const genreCountMap = new Map<string, { id: string; name: string; slug: string; minutes: number; books: number }>();
  let totalGenreHits = 0;

  progressList.forEach((p) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bookGenres: any[] = p.book?.genres || [];
    bookGenres.forEach((bg) => {
      const g = bg.genre;
      if (!g) return;
      const existing = genreCountMap.get(g.id) || { id: g.id, name: g.name, slug: g.slug, minutes: 0, books: 0 };
      existing.books += 1;
      existing.minutes += Math.max(10, Math.round((p.book?.total_chapters || 1) * 8));
      genreCountMap.set(g.id, existing);
      totalGenreHits++;
    });
  });

  const genres: GenreStat[] = Array.from(genreCountMap.values())
    .map((g) => ({
      genreId: g.id,
      name: g.name,
      slug: g.slug,
      minutesRead: g.minutes,
      booksCount: g.books,
      percentage: totalGenreHits > 0 ? Math.round((g.books / totalGenreHits) * 100) : 0,
    }))
    .sort((a, b) => b.booksCount - a.booksCount)
    .slice(0, 6);

  // J. Reading Insights & Time of Day Analysis
  let morningHits = 0;
  let afternoonHits = 0;
  let eveningHits = 0;
  let nightHits = 0;
  const dayOfWeekCount: Record<string, number> = {};

  sessions.forEach((s) => {
    const started = new Date(s.started_at || s.created_at);
    const hour = started.getHours();

    if (hour >= 6 && hour < 12) morningHits++;
    else if (hour >= 12 && hour < 17) afternoonHits++;
    else if (hour >= 17 && hour < 22) eveningHits++;
    else nightHits++;

    const dName = dayNames[started.getDay()];
    dayOfWeekCount[dName] = (dayOfWeekCount[dName] || 0) + 1;
  });

  const totalSessionCount = sessions.length;
  const defaultTotal = Math.max(1, morningHits + afternoonHits + eveningHits + nightHits);

  let bestTimeOfDay: TimeOfDaySlot = "Evening";
  const maxSlot = Math.max(morningHits, afternoonHits, eveningHits, nightHits);
  if (maxSlot === morningHits && morningHits > 0) bestTimeOfDay = "Morning";
  else if (maxSlot === afternoonHits && afternoonHits > 0) bestTimeOfDay = "Afternoon";
  else if (maxSlot === eveningHits && eveningHits > 0) bestTimeOfDay = "Evening";
  else if (maxSlot === nightHits && nightHits > 0) bestTimeOfDay = "Night";

  let mostActiveDay = "—";
  let maxDayCount = 0;
  Object.entries(dayOfWeekCount).forEach(([d, count]) => {
    if (count > maxDayCount) {
      maxDayCount = count;
      mostActiveDay = d;
    }
  });

  const avgSessionMinutes = totalSessionCount > 0 ? Math.round(totalMinutesRead / totalSessionCount) : 0;
  const activeDaysCount = new Set(activityDates).size;
  const avgDailyMinutes = activeDaysCount > 0 ? Math.round(totalMinutesRead / activeDaysCount) : 0;
  const completionRate = progressList.length > 0 ? Math.round((totalBooksCompleted / progressList.length) * 100) : 0;

  const insights: ReadingInsight = {
    bestTimeOfDay,
    morningPercentage: Math.round((morningHits / defaultTotal) * 100),
    afternoonPercentage: Math.round((afternoonHits / defaultTotal) * 100),
    eveningPercentage: Math.round((eveningHits / defaultTotal) * 100),
    nightPercentage: Math.round((nightHits / defaultTotal) * 100),
    avgSessionMinutes,
    avgDailyMinutes,
    mostActiveDayOfWeek: mostActiveDay,
    completionRate,
  };

  // K. Achievements Progression & Auto-Unlock
  const userAchMap = new Map(userAchievements.map((ua) => [ua.achievement_id, ua]));
  const achievementsToInsert: {
    user_id: string;
    achievement_id: string;
    progress_value: number;
    is_unlocked: boolean;
    unlocked_at: string | null;
  }[] = [];

  const achievementsWithProgress: AchievementWithProgress[] = allAchievements.map((ach) => {
    const existing = userAchMap.get(ach.id);
    let progressVal = existing?.progress_value || 0;

    switch (ach.target_type) {
      case "chapters_read":
        progressVal = Math.max(progressVal, totalChaptersRead);
        break;
      case "pages_read":
        progressVal = Math.max(progressVal, totalPagesRead);
        break;
      case "books_completed":
        progressVal = Math.max(progressVal, totalBooksCompleted);
        break;
      case "minutes_read":
        progressVal = Math.max(progressVal, totalMinutesRead);
        break;
      case "streak_days":
        progressVal = Math.max(progressVal, longestStreak);
        break;
      case "genres_read":
        progressVal = Math.max(progressVal, genres.length);
        break;
      case "highlights_created":
        progressVal = Math.max(progressVal, totalAnnotations);
        break;
      case "night_sessions":
        progressVal = Math.max(progressVal, nightHits);
        break;
    }

    const isUnlocked = progressVal >= ach.target_value;
    const unlockedAt = existing?.is_unlocked
      ? existing.unlocked_at
      : isUnlocked
      ? new Date().toISOString()
      : null;

    if (!existing || (isUnlocked && !existing.is_unlocked)) {
      achievementsToInsert.push({
        user_id: userId,
        achievement_id: ach.id,
        progress_value: progressVal,
        is_unlocked: isUnlocked,
        unlocked_at: unlockedAt,
      });
    }

    const percent = Math.min(100, Math.round((progressVal / ach.target_value) * 100));

    return {
      ...ach,
      progressValue: progressVal,
      isUnlocked,
      unlockedAt,
      percent,
    };
  });

  // Background sync newly unlocked achievements
  if (achievementsToInsert.length > 0) {
    (async () => {
      try {
        const { error } = await supabase
          .from("user_achievements")
          .upsert(achievementsToInsert, { onConflict: "user_id,achievement_id" });
        if (error) console.error("Error auto-updating user achievements:", error);
      } catch (err) {
        console.error("Failed to sync user achievements:", err);
      }
    })();
  }

  // L. Recent Reading History
  const recentHistory: ReadingHistoryItem[] = progressList.slice(0, 10).map((p) => {
    return {
      id: p.id,
      bookId: p.book_id,
      bookTitle: p.book?.title || "Untitled Book",
      bookSlug: p.book?.slug || "",
      coverImageUrl: p.book?.cover_image_url || null,
      chapterTitle: p.current_chapter?.title || null,
      chapterNumber: p.current_chapter?.chapter_number || 1,
      durationMinutes: p.current_chapter?.estimated_read_minutes || 5,
      pagesRead: Math.max(1, Math.round((Number(p.progress_percentage || 0) / 100) * (p.book?.total_chapters || 1) * 4)),
      timestamp: p.last_read_at || p.updated_at || new Date().toISOString(),
      progressPercentage: Number(p.progress_percentage || 0),
      isCompleted: p.is_completed || Number(p.progress_percentage || 0) >= 100,
    };
  });

  const summary: ReadingSummaryStats = {
    totalBooksCompleted,
    totalChaptersRead,
    totalPagesRead,
    totalMinutesRead,
    currentStreakDays: currentStreak,
    longestStreakDays: longestStreak,
    todayMinutesRead,
    dailyGoalMinutes: goals.daily_minutes_goal,
    weeklyDaysGoal: goals.weekly_days_goal,
    annualBooksGoal: goals.annual_books_goal,
  };

  return {
    summary,
    goals,
    dailyActivity,
    monthlyActivity,
    genres,
    insights,
    achievements: achievementsWithProgress,
    recentHistory,
  };
}
