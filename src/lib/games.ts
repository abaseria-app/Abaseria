// The three games (Dec 4, 2026). They play with real products from the catalog. Prices are either one a
// shopper saw at a store or the typical-price estimate, and the screen always says which.
import { comparable, type CatalogItem } from './search';

export const GAME_SCORES = 'gameScores';
export const ROUNDS = 10;
export const BASKET_CENTAVOS = 50000;
export const BASKET_CARDS = 12;
export const PAIRS = 6;

export interface Priced {
  key: string;
  name: string;
  image: string | null;
  centavos: number;
  /** Where the price was seen; null when it's an estimate. */
  seen: { store: string; day: string } | null;
}

/** Products with a per-piece price: the latest store price, otherwise the estimate. Per-kilo prices are left out. */
export function priced(items: CatalogItem[]): Priced[] {
  return items.flatMap((i) => {
    const p = i.prices.find((x) => x.priceType !== 'perkg');
    const centavos = p ? comparable(p) : (i.srpCentavos ?? 0);
    if (!centavos || centavos <= 0 || /^(barcode |unnamed)/i.test(i.name)) return [];
    const name = i.size && !i.name.includes(i.size) ? `${i.name} ${i.size}` : i.name;
    return [{ key: i.key, name, image: i.image, centavos, seen: p ? { store: p.storeLabel, day: p.seenOn } : null }];
  });
}

export function shuffle<T>(list: T[], random: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Three different prices, one of them right, rounded to whole pesos for the wrong ones. */
export function choices(centavos: number, random: () => number = Math.random): number[] {
  const out = new Set([centavos]);
  for (const f of shuffle([0.5, 0.65, 0.75, 1.3, 1.5, 1.8], random)) {
    if (out.size === 3) break;
    out.add(Math.max(100, Math.round((centavos * f) / 100) * 100));
  }
  for (let n = 1; out.size < 3; n++) out.add(centavos + n * 500);
  return [...out].sort((a, b) => a - b);
}

/** 0 to 100: how close to the budget without going over. Over the budget scores 0. */
export const basketScore = (total: number, budget = BASKET_CENTAVOS) => (total > budget ? 0 : Math.round((total / budget) * 100));

export interface Card {
  id: number;
  key: string;
  name: string;
  image: string;
}

export function deck(items: CatalogItem[], random: () => number = Math.random): Card[] | null {
  const seen = new Set<string>();
  const withPhoto = items.filter((i) => i.image && !seen.has(i.image) && seen.add(i.image));
  if (withPhoto.length < PAIRS) return null;
  const pick = shuffle(withPhoto, random).slice(0, PAIRS);
  return shuffle([...pick, ...pick], random).map((i, id) => ({ id, key: i.key, name: i.name, image: i.image! }));
}

export interface Scores {
  presyo?: number;
  kasya?: number;
  /** Fewest tries to clear the board. */
  tugma?: number;
}

export function parseScores(raw: string | null | undefined): Scores {
  try {
    return (JSON.parse(raw ?? '') as Scores) ?? {};
  } catch {
    return {};
  }
}

export function best(old: Scores, game: keyof Scores, score: number): Scores {
  const was = old[game];
  const better = was == null || (game === 'tugma' ? score < was : score > was);
  return better ? { ...old, [game]: score } : old;
}
