// Excerpt from LangExam AI Coach. (c) 2026 Necati Mehmet Yerdelen. All rights reserved.
// For portfolio review only. Imports point to private modules.
/**
 * Adaptive placement (staircase): start at B1, one level up after a correct answer, one down after
 * a wrong one. Areas rotate vocabulary → grammar → reading → listening, 3 rounds = 12 questions.
 *
 * Scoring (`scorePlacement`) is a maximum-likelihood ability estimate (θ, levels A2=0 … C1=3)
 * under a 3-parameter logistic model: every item has difficulty = its level and a 25% guessing
 * floor (4 options), so a lucky hit on a hard item moves θ much less than a miss on an easy one.
 * Very fast correct answers count half (likely guesses) and a weak prior at B1 keeps 12 answers
 * from swinging to the extremes. A level is assigned only when θ is clearly inside it.
 * Questions seen in earlier attempts are served last, the longest-ago ones first.
 */
import type { CEFRLevel, LanguageCode, SkillType } from '@/types/exam';
import type {
  PlacementAnswer,
  PlacementArea,
  PlacementAreaScore,
  PlacementLevel,
  PlacementQuestion,
  PlacementResult,
} from '@/types/placement';

import { PLACEMENT_QUESTIONS } from '../data/questions';

export const PLACEMENT_LEVELS: readonly PlacementLevel[] = ['A2', 'B1', 'B2', 'C1'];
export const PLACEMENT_AREAS: readonly PlacementArea[] = [
  'vocabulary',
  'grammar',
  'reading',
  'listening',
];
export const PLACEMENT_LENGTH = 12;
const START_LEVEL = 1; // B1

export const AREA_LABELS: Record<PlacementArea, string> = {
  vocabulary: 'Kelime bilgisi',
  grammar: 'Dilbilgisi',
  reading: 'Okuduğunu anlama',
  listening: 'Dinlediğini anlama',
};

/** Which exam skill a weak placement area should feed in the coach plan. */
const AREA_SKILL: Record<PlacementArea, SkillType> = {
  vocabulary: 'speaking',
  grammar: 'writing',
  reading: 'reading',
  listening: 'listening',
};

const levelIndex = (l: PlacementLevel) => PLACEMENT_LEVELS.indexOf(l);

/** 4 options → 25% chance to guess right */
const GUESS = 0.25;
/** Item discrimination (logistic slope) */
const SLOPE = 1.7;
/** Weak prior: B1 ± 1.5 levels */
const PRIOR_MEAN = 1;
const PRIOR_SD = 1.5;
/** Correct answers faster than this are weighted as possible guesses */
const MIN_ANSWER_MS = { plain: 2500, passage: 6000 } as const;

const pCorrect = (theta: number, difficulty: number) =>
  GUESS + (1 - GUESS) / (1 + Math.exp(-SLOPE * (theta - difficulty)));

/** How much an answer counts: full, or half for a suspiciously fast correct answer. */
function answerWeight(a: PlacementAnswer): number {
  if (!a.correct || a.ms === undefined) return 1;
  const min = a.long ? MIN_ANSWER_MS.passage : MIN_ANSWER_MS.plain;
  return a.ms < min ? 0.5 : 1;
}

/** MAP estimate of θ on a grid (−1.5 … 4). */
export function estimateTheta(
  answers: PlacementAnswer[],
  prior: { mean: number; sd: number } = { mean: PRIOR_MEAN, sd: PRIOR_SD },
): number {
  let best = prior.mean;
  let bestLog = -Infinity;
  for (let theta = -1.5; theta <= 4.0001; theta += 0.05) {
    let log = -((theta - prior.mean) ** 2) / (2 * prior.sd ** 2);
    for (const a of answers) {
      const p = pCorrect(theta, levelIndex(a.level));
      log += answerWeight(a) * Math.log(a.correct ? p : 1 - p);
    }
    if (log > bestLog) {
      bestLog = log;
      best = theta;
    }
  }
  return Math.round(best * 100) / 100;
}

/** Level of the next question after `answers` (staircase). */
export function nextLevelIndex(answers: PlacementAnswer[]): number {
  const last = answers.at(-1);
  if (!last) return START_LEVEL;
  const i = levelIndex(last.level) + (last.correct ? 1 : -1);
  return Math.min(PLACEMENT_LEVELS.length - 1, Math.max(0, i));
}

/**
 * Next question: the area in rotation at the staircase level, unused; if that cell is used up,
 * the nearest level (harder first when the last answer was correct).
 */
export function pickNextQuestion(
  language: LanguageCode,
  answers: PlacementAnswer[],
  /** Ids of earlier attempts, oldest first: used only when nothing fresh is left */
  seen: readonly string[] = [],
): PlacementQuestion | null {
  if (answers.length >= PLACEMENT_LENGTH) return null;
  const area = PLACEMENT_AREAS[answers.length % PLACEMENT_AREAS.length];
  const target = nextLevelIndex(answers);
  const used = new Set(answers.map((a) => a.questionId));
  const pool = PLACEMENT_QUESTIONS.filter(
    (q) => q.language === language && q.area === area && !used.has(q.id),
  );
  const upFirst = answers.at(-1)?.correct ?? true;
  const seenAt = new Map(seen.map((id, i) => [id, i]));
  const lastSeen = (q: PlacementQuestion) => seenAt.get(q.id) ?? -1;
  const levelOrder = (maxDistance: number) => {
    const order: number[] = [];
    for (let d = 0; d <= maxDistance; d += 1) {
      for (const i of upFirst ? [target + d, target - d] : [target - d, target + d]) {
        if (i >= 0 && i < PLACEMENT_LEVELS.length && !order.includes(i)) order.push(i);
      }
    }
    return order;
  };
  const nearest = (candidates: PlacementQuestion[]) => {
    const at = (i: number) => candidates.filter((x) => levelIndex(x.level) === i);
    // 1) a fresh item at the target level or one level away (the estimate uses the item's own
    //    level, so a one-level detour costs little), 2) a repeat as close as possible.
    for (const i of levelOrder(1)) {
      const fresh = at(i).find((x) => !seenAt.has(x.id));
      if (fresh) return fresh;
    }
    for (const i of levelOrder(PLACEMENT_LEVELS.length)) {
      const cell = at(i);
      if (cell.length) return cell.reduce((a, b) => (lastSeen(b) < lastSeen(a) ? b : a));
    }
    return null;
  };
  // Safety net: if the area in rotation is used up, any unused item of the language (nearest
  // level) keeps the test going; null only when the whole bank is exhausted (the test ends).
  return (
    nearest(pool) ??
    nearest(PLACEMENT_QUESTIONS.filter((q) => q.language === language && !used.has(q.id)))
  );
}

/**
 * θ → CEFR. A level needs θ at least 0.3 above its difficulty (≈ 70%+ success there), so a
 * learner who alternates between passing B2 and failing C1 items stays B2. C2 cannot be proven.
 */
export function levelFromTheta(theta: number): CEFRLevel {
  const idx = Math.floor(theta - 0.3 + 0.5);
  if (idx < 0) return 'A1';
  return PLACEMENT_LEVELS[Math.min(PLACEMENT_LEVELS.length - 1, idx)];
}

/** θ → 0–1 bar value (A1 floor … C1 ceiling) */
const thetaScore = (theta: number) => Math.min(1, Math.max(0, (theta + 0.5) / 4));

export function scorePlacement(
  language: LanguageCode,
  answers: PlacementAnswer[],
  at = new Date(),
): PlacementResult {
  const theta = estimateTheta(answers);

  // Per area: same estimator, pulled towards the overall ability (only 3 answers each).
  const areas: PlacementAreaScore[] = PLACEMENT_AREAS.map((area) => {
    const own = answers.filter((a) => a.area === area);
    const t = own.length ? estimateTheta(own, { mean: theta, sd: 0.8 }) : theta;
    return {
      area,
      answered: own.length,
      correct: own.filter((a) => a.correct).length,
      score: thetaScore(t),
    };
  });
  const overall = thetaScore(theta);
  // Weak = the area had wrong answers and sits clearly below the overall ability.
  const missed = new Set(answers.filter((a) => !a.correct).map((a) => a.area));
  const focusSkills = areas
    .filter((a) => missed.has(a.area) && a.score < overall - 0.05)
    .sort((a, b) => a.score - b.score)
    .slice(0, 2)
    .map((a) => AREA_SKILL[a.area]);

  return {
    language,
    level: levelFromTheta(theta),
    at: at.toISOString(),
    correct: answers.filter((a) => a.correct).length,
    total: answers.length,
    areas,
    focusSkills: [...new Set(focusSkills)],
  };
}
