import { createCard } from "./srs.mjs";

export function filterQuestions(
  questions,
  { subject = "ALL", mode = "all", tag = "ALL" } = {}
) {
  const list = Array.isArray(questions) ? questions : [];
  return list.filter((q) => {
    if (subject && subject !== "ALL" && q.subject !== subject) {
      return false;
    }
    if (tag && tag !== "ALL") {
      if (!Array.isArray(q.tags) || !q.tags.includes(tag)) {
        return false;
      }
    }
    switch (mode) {
      case "wrong":
        return (q.wrongCount || 0) > 0 || q.lastResult === "wrong";
      case "bookmarked":
        return Boolean(q.bookmarked);
      case "unseen":
        return (q.attempts || 0) === 0;
      case "all":
      default:
        return true;
    }
  });
}

export function createExamSession(
  questions,
  {
    subject = "ALL",
    mode = "all",
    count = 10,
    shuffle = true,
    timeLimitSec = 1200,
    rng = Math.random,
  } = {}
) {
  const filtered = filterQuestions(questions, { subject, mode });
  const pool = [...filtered];

  if (shuffle) {
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  const limit = Math.max(0, Math.trunc(Number(count) || 0));
  const selected = pool.slice(0, limit);
  const now = new Date();
  const randSuffix = Math.floor(rng() * 1_000_000)
    .toString(36)
    .padStart(4, "0");

  return {
    id: `exam-${now.getTime()}-${randSuffix}`,
    startedAt: now.toISOString(),
    timeLimitSec,
    questions: selected,
    answers: {},
    submitted: false,
    result: null,
  };
}

export function recordAnswer(session, questionId, choiceIndex) {
  return {
    ...session,
    answers: {
      ...(session.answers || {}),
      [questionId]: choiceIndex,
    },
  };
}

export function gradeExamSession(session) {
  const questions = Array.isArray(session?.questions) ? session.questions : [];
  const answers = session?.answers || {};

  let answered = 0;
  let correct = 0;
  let wrong = 0;
  const details = [];
  const wrongQuestions = [];

  for (const question of questions) {
    const hasAnswer =
      Object.prototype.hasOwnProperty.call(answers, question.id) &&
      answers[question.id] !== null &&
      answers[question.id] !== undefined;
    const selected = hasAnswer ? answers[question.id] : null;
    const isCorrect = hasAnswer && selected === question.answerIndex;

    if (hasAnswer) {
      answered += 1;
    }
    if (isCorrect) {
      correct += 1;
    } else {
      wrong += 1;
      wrongQuestions.push(question);
    }

    details.push({
      questionId: question.id,
      selected,
      answerIndex: question.answerIndex,
      isCorrect,
      question,
    });
  }

  const total = questions.length;
  const scorePct = total === 0 ? 0 : Math.round((correct / total) * 100);

  return {
    total,
    answered,
    correct,
    wrong,
    scorePct,
    details,
    wrongQuestions,
  };
}

export function applySessionResultsToQuestions(
  questions,
  gradeResult,
  now = new Date()
) {
  const list = Array.isArray(questions) ? questions : [];
  const details = Array.isArray(gradeResult?.details) ? gradeResult.details : [];
  const answeredById = new Map();

  for (const detail of details) {
    if (detail.selected !== null && detail.selected !== undefined) {
      answeredById.set(detail.questionId, detail);
    }
  }

  const timestamp = (now instanceof Date ? now : new Date(now)).toISOString();

  return list.map((q) => {
    const detail = answeredById.get(q.id);
    if (!detail) {
      return { ...q };
    }
    return {
      ...q,
      attempts: Number(q.attempts || 0) + 1,
      wrongCount: Number(q.wrongCount || 0) + (detail.isCorrect ? 0 : 1),
      lastResult: detail.isCorrect ? "correct" : "wrong",
      lastAttemptAt: timestamp,
    };
  });
}

export function createSrsCardFromQuestion(question, now = new Date()) {
  const choices = Array.isArray(question.choices) ? question.choices : [];
  const correctChoice = choices[question.answerIndex] ?? "";
  const baseTags = Array.isArray(question.tags) ? question.tags : [];
  const tags = Array.from(new Set([...baseTags, "오답노트"]));

  return createCard(
    {
      id: `card-cbt-${question.id}`,
      deck: `오답노트 - ${question.subject || "일반"}`,
      front: question.question,
      back: `정답: ${correctChoice}\n\n해설: ${question.explanation || ""}`,
      hint: baseTags.join(", "),
      sourceType: "cbt-wrong",
      sourceId: question.id,
      tags,
    },
    now
  );
}
