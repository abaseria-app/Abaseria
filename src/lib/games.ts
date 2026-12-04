// The three games (Dec 4, 2026). They play with real products from the catalog. Prices are either one a
// shopper saw at a store or the typical-price estimate, and the screen always says which.
import { comparable, type CatalogItem } from './search';

export const BASKET_CENTAVOS = 50000;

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

/** 0 to 100: how close to the budget without going over. Over the budget scores 0. */
export const basketScore = (total: number, budget = BASKET_CENTAVOS) => (total > budget ? 0 : Math.round((total / budget) * 100));

export interface Card {
  id: number;
  key: string;
  name: string;
  image: string;
}

export function deck(items: CatalogItem[], pairs: number, random: () => number = Math.random): Card[] | null {
  const seen = new Set<string>();
  const withPhoto = items.filter((i) => i.image && !seen.has(i.image) && seen.add(i.image));
  if (withPhoto.length < pairs) return null;
  const pick = shuffle(withPhoto, random).slice(0, pairs);
  return shuffle([...pick, ...pick], random).map((i, id) => ({ id, key: i.key, name: i.name, image: i.image! }));
}
