export const RATINGS = Object.freeze({
  AGAIN: 1,
  HARD: 2,
  GOOD: 3,
  EASY: 4,
});

function toDate(value) {
  return value instanceof Date ? value : new Date(value);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function todayKey(now = new Date()) {
  const d = toDate(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function addDays(dateKey, days) {
  const parts = String(dateKey).split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    throw new RangeError(`Invalid dateKey: ${dateKey}`);
  }
  const [year, month, day] = parts;
  const delta = Math.trunc(Number(days) || 0);
  const utc = new Date(Date.UTC(year, month - 1, day + delta));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function createCard(
  {
    id,
    deck,
    front,
    back,
    hint = "",
    sourceType = "manual",
    sourceId = null,
    tags = [],
  },
  now = new Date()
) {
  const nowDate = toDate(now);
  return {
    id: id ?? `card-${nowDate.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    deck: deck || "기본",
    front: String(front ?? ""),
    back: String(back ?? ""),
    hint: String(hint ?? ""),
    sourceType,
    sourceId,
    tags: Array.isArray(tags) ? [...tags] : [],
    interval: 0,
    easeFactor: 2.5,
    repetitions: 0,
    lapses: 0,
    dueDate: todayKey(nowDate),
    lastReviewedAt: null,
    createdAt: nowDate.toISOString(),
  };
}

export function reviewCard(card, rating, now = new Date()) {
  if (!Number.isInteger(rating) || rating < RATINGS.AGAIN || rating > RATINGS.EASY) {
    throw new RangeError(`Invalid SRS rating: ${rating}. Expected 1, 2, 3, or 4.`);
  }

  const nowDate = toDate(now);
  const reps = Number(card.repetitions || 0);
  const prevInterval = Number(card.interval || 0);
  const ef = Number.isFinite(card.easeFactor) ? Number(card.easeFactor) : 2.5;
  const prevLapses = Number(card.lapses || 0);

  let repetitions = reps;
  let lapses = prevLapses;
  let interval = prevInterval;
  let easeFactor = ef;
  let isCorrect = true;

  switch (rating) {
    case RATINGS.AGAIN:
      repetitions = 0;
      lapses = prevLapses + 1;
      interval = 1;
      easeFactor = Math.max(1.3, ef - 0.2);
      isCorrect = false;
      break;
    case RATINGS.HARD:
      repetitions = reps > 0 ? Math.max(1, reps + 1) : 1;
      interval = reps === 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
      easeFactor = Math.max(1.3, ef - 0.15);
      isCorrect = true;
      break;
    case RATINGS.GOOD:
      repetitions = reps + 1;
      interval =
        reps === 0
          ? 1
          : reps === 1
            ? 6
            : Math.max(1, Math.round(prevInterval * ef));
      easeFactor = ef;
      isCorrect = true;
      break;
    case RATINGS.EASY:
      repetitions = reps + 1;
      interval =
        reps === 0
          ? 4
          : reps === 1
            ? 8
            : Math.max(2, Math.round(prevInterval * ef * 1.3));
      easeFactor = Math.min(3.5, +(ef + 0.15).toFixed(2));
      isCorrect = true;
      break;
    default:
      throw new RangeError(`Invalid SRS rating: ${rating}.`);
  }

  easeFactor = round2(easeFactor);
  const dueDate = addDays(todayKey(nowDate), interval);
  const lastReviewedAt = nowDate.toISOString();

  const updatedCard = {
    ...card,
    tags: Array.isArray(card.tags) ? [...card.tags] : [],
    interval,
    easeFactor,
    repetitions,
    lapses,
    dueDate,
    lastReviewedAt,
  };

  return {
    card: updatedCard,
    nextIntervalDays: interval,
    isCorrect,
  };
}

export function getCardStatus(card, now = new Date()) {
  void now;
  const reps = Number(card?.repetitions || 0);
  const interval = Number(card?.interval || 0);
  if (reps === 0 && !card?.lastReviewedAt) {
    return "new";
  }
  if (interval >= 21 && reps >= 3) {
    return "mastered";
  }
  if (reps < 2 || interval <= 1) {
    return "learning";
  }
  return "review";
}

export function getDueCards(cards, { deck = "ALL", now = new Date() } = {}) {
  const today = todayKey(now);
  const list = Array.isArray(cards) ? cards : [];

  return list
    .filter((card) => {
      if (deck && deck !== "ALL" && card.deck !== deck) {
        return false;
      }
      const due = card.dueDate || today;
      return due <= today;
    })
    .sort((a, b) => {
      const aDue = a.dueDate || today;
      const bDue = b.dueDate || today;
      if (aDue !== bDue) {
        return aDue.localeCompare(bDue);
      }
      const aIsNew = getCardStatus(a, now) === "new" ? 1 : 0;
      const bIsNew = getCardStatus(b, now) === "new" ? 1 : 0;
      if (aIsNew !== bIsNew) {
        return aIsNew - bIsNew;
      }
      return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
    });
}

export function getSrsSummary(cards, now = new Date()) {
  const today = todayKey(now);
  const list = Array.isArray(cards) ? cards : [];
  const deckMap = new Map();

  let dueCount = 0;
  let newCount = 0;
  let learningCount = 0;
  let reviewCount = 0;
  let masteredCount = 0;

  for (const card of list) {
    const isDue = (card.dueDate || today) <= today;
    if (isDue) {
      dueCount += 1;
    }

    const status = getCardStatus(card, now);
    if (status === "new") newCount += 1;
    else if (status === "learning") learningCount += 1;
    else if (status === "review") reviewCount += 1;
    else if (status === "mastered") masteredCount += 1;

    const deckName = card.deck || "기본";
    let entry = deckMap.get(deckName);
    if (!entry) {
      entry = { name: deckName, total: 0, dueCount: 0 };
      deckMap.set(deckName, entry);
    }
    entry.total += 1;
    if (isDue) {
      entry.dueCount += 1;
    }
  }

  const decks = Array.from(deckMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  return {
    total: list.length,
    dueCount,
    newCount,
    learningCount,
    reviewCount,
    masteredCount,
    decks,
  };
}
