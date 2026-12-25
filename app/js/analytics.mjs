import { todayKey, addDays, getSrsSummary } from "./srs.mjs";

export function computeStreak(studyLogs, now = new Date()) {
  const logs = Array.isArray(studyLogs) ? studyLogs : [];
  const countsByDate = new Map();

  for (const log of logs) {
    if (!log || typeof log.date !== "string") continue;
    const count = Number(log.count || 0);
    if (count > 0) {
      countsByDate.set(log.date, (countsByDate.get(log.date) || 0) + count);
    }
  }

  const activeDates = Array.from(countsByDate.keys()).sort();
  const activeSet = new Set(activeDates);
  const today = todayKey(now);
  const yesterday = addDays(today, -1);
  const studiedToday = activeSet.has(today);

  let currentStreak = 0;
  let cursor = studiedToday ? today : activeSet.has(yesterday) ? yesterday : null;
  while (cursor && activeSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  let longestStreak = 0;
  let run = 0;
  let prevDate = null;
  for (const date of activeDates) {
    if (prevDate && addDays(prevDate, 1) === date) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) {
      longestStreak = run;
    }
    prevDate = date;
  }

  return {
    currentStreak,
    longestStreak,
    studiedToday,
  };
}

export function computeDailyActivity(studyLogs, days = 7, now = new Date()) {
  const logs = Array.isArray(studyLogs) ? studyLogs : [];
  const dayCount = Math.max(0, Math.trunc(Number(days) || 0));
  const today = todayKey(now);
  const buckets = new Map();

  for (const log of logs) {
    if (!log || typeof log.date !== "string") continue;
    let bucket = buckets.get(log.date);
    if (!bucket) {
      bucket = {
        totalCount: 0,
        cbtCount: 0,
        srsCount: 0,
        textbookCount: 0,
        durationSec: 0,
      };
      buckets.set(log.date, bucket);
    }
    const count = Number(log.count || 0);
    const duration = Number(log.durationSec || 0);
    bucket.totalCount += count;
    bucket.durationSec += duration;

    if (log.type === "cbt") {
      bucket.cbtCount += count;
    } else if (log.type === "srs") {
      bucket.srsCount += count;
    } else if (log.type === "textbook") {
      bucket.textbookCount += count;
    }
  }

  const result = [];
  for (let offset = -(dayCount - 1); offset <= 0; offset += 1) {
    const date = addDays(today, offset);
    const bucket = buckets.get(date);
    result.push({
      date,
      label: date.slice(5).replace("-", "/"),
      totalCount: bucket ? bucket.totalCount : 0,
      cbtCount: bucket ? bucket.cbtCount : 0,
      srsCount: bucket ? bucket.srsCount : 0,
      textbookCount: bucket ? bucket.textbookCount : 0,
      durationSec: bucket ? bucket.durationSec : 0,
    });
  }

  return result;
}

export function computeSubjectStats(questions) {
  const list = Array.isArray(questions) ? questions : [];
  const groups = new Map();

  for (const q of list) {
    const subject = q?.subject || "일반";
    let group = groups.get(subject);
    if (!group) {
      group = {
        subject,
        total: 0,
        attempted: 0,
        totalAttempts: 0,
        wrongCount: 0,
      };
      groups.set(subject, group);
    }

    const attempts = Number(q?.attempts || 0);
    const wrong = Number(q?.wrongCount || 0);
    group.total += 1;
    if (attempts > 0) {
      group.attempted += 1;
    }
    group.totalAttempts += attempts;
    group.wrongCount += wrong;
  }

  return Array.from(groups.values())
    .map((group) => {
      const correctAttempts = Math.max(0, group.totalAttempts - group.wrongCount);
      const accuracyPct =
        group.totalAttempts === 0
          ? 0
          : Math.round((correctAttempts / group.totalAttempts) * 100);
      return {
        subject: group.subject,
        total: group.total,
        attempted: group.attempted,
        wrongCount: group.wrongCount,
        accuracyPct,
        needsAttention: group.attempted > 0 && accuracyPct < 70,
      };
    })
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

export function computeDashboardSummary(
  {
    textbooks = [],
    questions = [],
    cards = [],
    studyLogs = [],
    settings = {},
  } = {},
  now = new Date()
) {
  void settings;
  const tbList = Array.isArray(textbooks) ? textbooks : [];
  const qList = Array.isArray(questions) ? questions : [];
  const cList = Array.isArray(cards) ? cards : [];
  const logList = Array.isArray(studyLogs) ? studyLogs : [];

  const streak = computeStreak(logList, now);
  const dailyActivity = computeDailyActivity(logList, 7, now);
  const subjectStats = computeSubjectStats(qList);
  const srsSummary = getSrsSummary(cList, now);

  const textbookCount = tbList.length;
  const avgReadProgress =
    textbookCount === 0
      ? 0
      : Math.round(
          tbList.reduce((sum, tb) => {
            if (typeof tb?.readProgress === "number" && Number.isFinite(tb.readProgress)) {
              return sum + tb.readProgress;
            }
            if (typeof tb?.progress === "number" && Number.isFinite(tb.progress)) {
              return sum + tb.progress;
            }
            const totalPages = Number(tb?.totalPages || 0);
            const currentPage = Number(tb?.currentPage ?? tb?.lastPage ?? 0);
            if (totalPages > 0) {
              return sum + Math.min(100, Math.round((currentPage / totalPages) * 100));
            }
            return sum;
          }, 0) / textbookCount
        );

  const totalQuestions = qList.length;
  const wrongNoteCount = qList.filter(
    (q) => (q?.wrongCount || 0) > 0 || q?.lastResult === "wrong"
  ).length;

  const todayEntry = dailyActivity[dailyActivity.length - 1];
  const todayCbtCount = todayEntry ? todayEntry.cbtCount : 0;
  const todaySrsCount = todayEntry ? todayEntry.srsCount : 0;
  const weakSubjects = subjectStats.filter((stat) => stat.needsAttention);

  return {
    streak,
    dailyActivity,
    subjectStats,
    srsSummary,
    textbookCount,
    avgReadProgress,
    totalQuestions,
    wrongNoteCount,
    todayCbtCount,
    todaySrsCount,
    weakSubjects,
  };
}
