// The shopper's money cat: which one they chose, and its Level 1 clips. No score picks the mood yet.
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db, setSetting } from '../lib/db';

const CATS = ['black', 'white', 'orange'] as const;
type Cat = (typeof CATS)[number];
const still = (cat: Cat) => `${import.meta.env.BASE_URL}cats/${cat}.webp`;
const clip = (cat: Cat, n: number) => `${import.meta.env.BASE_URL}clips/cats/${cat}-${String(n + 1).padStart(2, '0')}.mp4`;

function useCat(): Cat {
  const saved = useLiveQuery(async () => (await db.settings.get('companionCat'))?.value, []);
  return CATS.find((c) => c === saved) ?? 'black';
}

/** The way in, shown on Profile and on Budget. */
export function CatCard({ onOpen }: { onOpen: () => void }) {
  const cat = useCat();
  return (
    <button className="me-item" onClick={onOpen}>
      <img src={still(cat)} alt="" width={64} height={64} style={{ borderRadius: 12 }} />
      <span className="me-text"><strong>{S.cat.title}</strong><small>{S.cat.line}</small></span>
      <span className="me-go" aria-hidden="true">›</span>
    </button>
  );
}

export function CatPanel() {
  const cat = useCat();
  const [mood, setMood] = useState(0);
  return (
    <section className="card">
      <div className="chips" role="radiogroup" aria-label={S.cat.pick}>
        {CATS.map((c) => (
          <button key={c} role="radio" aria-checked={cat === c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => void setSetting('companionCat', c)}>{S.cat.names[c]}</button>
        ))}
      </div>
      <video key={`${cat}-${mood}`} src={clip(cat, mood)} poster={still(cat)} aria-label={`${S.cat.names[cat]}, ${S.cat.moods[mood]}`} autoPlay={!window.matchMedia('(prefers-reduced-motion: reduce)').matches} loop muted playsInline controls style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 12 }} />
      <p className="hint small">{S.cat.note}</p>
      <div className="chips">
        {S.cat.moods.map((name, i) => (
          <button key={name} aria-pressed={mood === i} className={`chip ${mood === i ? 'on' : ''}`} onClick={() => setMood(i)}>{name}</button>
        ))}
      </div>
    </section>
  );
}
