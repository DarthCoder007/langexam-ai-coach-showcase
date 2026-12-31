// Excerpt from LangExam AI Coach. (c) 2026 Necati Mehmet Yerdelen. All rights reserved.
// For portfolio review only. Imports point to private modules.
/**
 * Spaced repetition with FSRS (Free Spaced Repetition Scheduler, v4.5 default weights). Pure.
 *
 * Each card keeps a memory state: difficulty D (1–10), stability S (days until recall drops to 90 %)
 * and the last review day; retrievability R = (1 + F·t/S)^-0.5 is derived from them. The next
 * review is scheduled when R reaches the desired retention (90 % → interval ≈ S).
 *
 * `box` (0–5) is still written, derived from S, so older app versions, the deck statistics and
 * the "Yeni / Öğreniliyor / Pekişiyor / Öğrenildi" stages keep working.
 */
import { addDays, diffInDays } from '@/lib/date';
import type { CardProgress, ReviewGrade } from '@/types';

export const MAX_BOX = 5;

/** FSRS-4.5 default parameters */
export const FSRS_WEIGHTS = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072,
  0.0793, 0.3246, 1.587, 0.2272, 2.8755,
] as const;
const w = FSRS_WEIGHTS;
const DECAY = -0.5;
const FACTOR = 19 / 81; // 0.9 ** (1 / DECAY) - 1
export const DESIRED_RETENTION = 0.9;
export const MAX_INTERVAL_DAYS = 365;

/** Leitner intervals of the pre-FSRS scheduler (box n → days), used for migration and `box` */
const LEITNER_INTERVALS = [0, 1, 3, 7, 16, 35];

/** FSRS rating: 1 again · 2 hard · 3 good · 4 easy */
type Rating = 1 | 2 | 3 | 4;
const RATING: Record<ReviewGrade, Rating> = { again: 1, good: 3, easy: 4 };

const clampD = (d: number) => Math.min(10, Math.max(1, d));
const round3 = (x: number) => Math.round(x * 1000) / 1000;

const initialStability = (r: Rating) => Math.max(0.1, w[r - 1]);
const initialDifficulty = (r: Rating) => clampD(w[4] - (r - 3) * w[5]);

/** Probability of recalling a card `elapsedDays` after its last review. */
export function forgettingCurve(elapsedDays: number, stability: number): number {
  return (1 + (FACTOR * Math.max(0, elapsedDays)) / stability) ** DECAY;
}

/** Days until retrievability falls to `retention`. */
export function intervalFor(stability: number, retention = DESIRED_RETENTION): number {
  const days = (stability / FACTOR) * (retention ** (1 / DECAY) - 1);
  return Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.round(days)));
}

function nextDifficulty(d: number, r: Rating): number {
  const next = d - w[6] * (r - 3);
  // Mean reversion towards the "easy" initial difficulty keeps D from drifting to the bounds
  return clampD(w[7] * initialDifficulty(4) + (1 - w[7]) * next);
}

function recallStability(d: number, s: number, rRetrievability: number, r: Rating): number {
  const hardPenalty = r === 2 ? w[15] : 1;
  const easyBonus = r === 4 ? w[16] : 1;
  return (
    s *
    (Math.exp(w[8]) *
      (11 - d) *
      s ** -w[9] *
      (Math.exp(w[10] * (1 - rRetrievability)) - 1) *
      hardPenalty *
      easyBonus +
      1)
  );
}

function forgetStability(d: number, s: number, rRetrievability: number): number {
  const next =
    w[11] * d ** -w[12] * ((s + 1) ** w[13] - 1) * Math.exp(w[14] * (1 - rRetrievability));
  return Math.min(s, Math.max(0.1, next));
}

/** Legacy box for a stability (thresholds = 90 % of the old Leitner intervals). */
export function boxFromStability(stability: number): number {
  let box = 0;
  for (let i = 1; i <= MAX_BOX; i += 1) if (stability >= LEITNER_INTERVALS[i] * 0.9) box = i;
  return box;
}

/** A card that has an FSRS memory state */
export type FsrsCard = CardProgress & Required<Pick<CardProgress, 'stability' | 'difficulty'>>;

export const hasFsrsState = (p: CardProgress): p is FsrsCard =>
  typeof p.stability === 'number' && typeof p.difficulty === 'number';

/**
 * Leitner card (box 0–5) → FSRS state, without losing anything: box, due, reviews and lapses are
 * kept; stability comes from the box interval, difficulty from the lapse rate, the last review
 * day from due − interval. Cards that already have FSRS state are returned unchanged.
 */
export function migrateCard(p: CardProgress): CardProgress {
  if (hasFsrsState(p)) return p;
  const box = Math.min(MAX_BOX, Math.max(0, Math.round(p.box ?? 0)));
  const interval = LEITNER_INTERVALS[box];
  const lapseRate = p.reviews > 0 ? p.lapses / p.reviews : 0;
  return {
    ...p,
    box,
    stability: box === 0 ? initialStability(1) : interval,
    difficulty: round3(clampD(4.5 + 4 * lapseRate)),
    lastReview: addDays(p.due, -interval),
  };
}

function schedule(prev: CardProgress | undefined, rating: Rating, today: string): CardProgress {
  const card = prev ? migrateCard(prev) : undefined;
  const reviews = (prev?.reviews ?? 0) + 1;
  const lapses = (prev?.lapses ?? 0) + (prev && rating === 1 ? 1 : 0);
  let stability: number;
  let difficulty: number;
  if (!card || !hasFsrsState(card) || card.reviews === 0) {
    stability = initialStability(rating);
    difficulty = initialDifficulty(rating);
  } else {
    const elapsed = card.lastReview ? Math.max(0, diffInDays(card.lastReview, today)) : 0;
    const retrievability = forgettingCurve(elapsed, card.stability);
    difficulty = nextDifficulty(card.difficulty, rating);
    stability =
      rating === 1
        ? forgetStability(card.difficulty, card.stability, retrievability)
        : recallStability(card.difficulty, card.stability, retrievability, rating);
  }
  stability = round3(Math.min(MAX_INTERVAL_DAYS * 2, stability));
  return {
    box: rating === 1 ? 0 : boxFromStability(stability),
    due: rating === 1 ? today : addDays(today, intervalFor(stability)),
    reviews,
    lapses,
    stability,
    difficulty: round3(difficulty),
    lastReview: today,
    updatedAt: new Date().toISOString(),
  };
}

/** Flashcard review: again = forgotten (back today), good / easy = recalled. */
export function nextProgress(
  prev: CardProgress | undefined,
  grade: ReviewGrade,
  today: string,
): CardProgress {
  return schedule(prev, RATING[grade], today);
}

/**
 * "Öğrenildi" (flashcard swipe right): an easy recall whose memory is lifted to the top legacy box
 * (stability ≥ the 35-day Leitner step), so the card counts as learned and leaves the queue for
 * about a month. A later lapse ("again") brings it straight back like any other card.
 */
export function masteredProgress(prev: CardProgress | undefined, today: string): CardProgress {
  const next = schedule(prev, 4, today);
  const stability = Math.max(next.stability ?? 0, LEITNER_INTERVALS[MAX_BOX]);
  return {
    ...next,
    stability,
    box: MAX_BOX,
    due: addDays(today, intervalFor(stability)),
  };
}

/**
 * Quiz answers nudge the schedule: a correct pick (recognition) does not count as a full review,
 * so it only creates a first state for unseen cards; a miss is a lapse (back today).
 */
export function quizProgress(
  prev: CardProgress | undefined,
  correct: boolean,
  today: string,
): CardProgress {
  if (correct) return prev ?? schedule(undefined, 3, today);
  return schedule(prev, 1, today);
}

/** Current probability of recall (1 for cards never reviewed or reviewed today). */
export function retrievability(p: CardProgress, today: string): number {
  const card = migrateCard(p);
  if (!hasFsrsState(card) || !card.lastReview) return 1;
  return forgettingCurve(Math.max(0, diffInDays(card.lastReview, today)), card.stability);
}

export const isDue = (p: CardProgress | undefined, today: string) => !p || p.due <= today;

export type MasteryStage = 'new' | 'learning' | 'reviewing' | 'learned';

export function masteryStage(p: CardProgress | undefined): MasteryStage {
  if (!p) return 'new';
  if (p.box >= MAX_BOX) return 'learned';
  return p.box >= 3 ? 'reviewing' : 'learning';
}

export const MASTERY_TR: Record<MasteryStage, string> = {
  new: 'Yeni',
  learning: 'Öğreniliyor',
  reviewing: 'Pekişiyor',
  learned: 'Öğrenildi',
};
