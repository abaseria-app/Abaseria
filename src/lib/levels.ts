// 100 levels for each game. A level's difficulty comes only from its number. Pass a level to open the next.
// Each passed level keeps its best score (0–100); the total is what's compared with other players.
import { BASKET_CENTAVOS, basketScore, shuffle, type Priced } from './games';

export const LEVELS = 100;
export const LEVELS_KEY = 'gameLevels';
export type Game = 'presyo' | 'kasya' | 'tugma';

/** Goes evenly from `from` at level 1 to `to` at level 100. */
const ramp = (level: number, from: number, to: number) => from + ((to - from) * (level - 1)) / (LEVELS - 1);

export function presyoLevel(level: number) {
  const questions = level <= 20 ? 5 : level <= 50 ? 7 : 10;
  return {
    questions,
    options: level <= 10 ? 2 : level <= 60 ? 3 : 4,
    /** How far apart the choices are, as a share of the real price. Smaller is harder. */
    gap: ramp(level, 0.5, 0.08),
    seconds: level <= 20 ? null : Math.round(20 - ((level - 21) * 13) / 79),
    need: Math.ceil((questions * (level <= 70 ? 7 : 8)) / 10),
  };
}

export function kasyaLevel(level: number) {
  return {
    budget: BASKET_CENTAVOS - 30000 + Math.floor((level - 1) / 25) * 10000,
    cards: Math.round(ramp(level, 6, 16)),
    target: Math.round(ramp(level, 70, 95)),
  };
}

export function tugmaLevel(level: number) {
  const pairs = Math.round(ramp(level, 3, 10));
  return { pairs, maxTries: Math.ceil(pairs * ramp(level, 3, 2)), peekMs: Math.round(ramp(level, 1000, 600)) };
}

/**
 * `count` different prices, one right, the others `gap` steps away. Wrong ones end in the same centavos as
 * the right one, so the ending doesn't give it away, and none is under 40% of it.
 */
export function levelChoices(centavos: number, count: number, gap: number, random: () => number = Math.random): number[] {
  const out = [centavos];
  const tail = centavos % 100;
  const apart = (x: number) => x >= Math.max(100, centavos * 0.4) && out.every((o) => Math.abs(o - x) >= 100);
  for (let step = 1; out.length < count; step++) {
    const first = random() < 0.5 ? -1 : 1;
    for (const sign of [first, -first]) {
      const x = Math.round((centavos * (1 + sign * gap * step) - tail) / 100) * 100 + tail;
      if (out.length < count && apart(x)) {
        out.push(x);
        break;
      }
    }
  }
  return out.sort((a, b) => a - b);
}

/** The best score any selection of these prices can reach. */
export function bestBasket(prices: number[], budget: number): number {
  let sums = new Set([0]);
  for (const p of prices) for (const s of [...sums]) if (s + p <= budget) sums.add(s + p);
  return basketScore(Math.max(...sums), budget);
}

/** Products for a Kasya level, only if the level can actually be passed with them. */
export function kasyaCards(items: Priced[], level: number, random: () => number = Math.random): Priced[] | null {
  const { budget, cards, target } = kasyaLevel(level);
  const pool = items.filter((p) => p.centavos <= budget / 2);
  if (pool.length < cards) return null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const pick = shuffle(pool, random).slice(0, cards);
    const total = pick.reduce((s, p) => s + p.centavos, 0);
    // The whole shelf shouldn't fit, or there's nothing to decide.
    if (total > budget && bestBasket(pick.map((p) => p.centavos), budget) >= target) return pick;
  }
  return null;
}

export const tugmaScore = (pairs: number, tries: number) => Math.min(100, Math.round((100 * pairs) / Math.max(1, tries)));

/** Best score per passed level; index 0 is level 1. */
export type Progress = Record<Game, number[]>;

export function parseProgress(raw: string | null | undefined): Progress {
  let v: Partial<Progress> | null = null;
  try {
    v = JSON.parse(raw ?? '') as Partial<Progress>;
  } catch {
    // Nothing saved yet.
  }
  const list = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is number => typeof n === 'number').slice(0, LEVELS) : []);
  return { presyo: list(v?.presyo), kasya: list(v?.kasya), tugma: list(v?.tugma) };
}

/** Records a passed level. A locked level is ignored. */
export function pass(progress: Progress, game: Game, level: number, score: number): Progress {
  const done = progress[game];
  if (level < 1 || level > LEVELS || level > done.length + 1) return progress;
  const next = [...done];
  next[level - 1] = Math.max(done[level - 1] ?? 0, Math.max(0, Math.min(100, Math.round(score))));
  return { ...progress, [game]: next };
}

export const totalPoints = (scores: number[]) => scores.reduce((s, n) => s + n, 0);
export const stars = (score: number) => (score >= 100 ? 3 : score >= 85 ? 2 : 1);
