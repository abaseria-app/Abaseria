import { useState, type ReactNode } from 'react';

/** The "Sorry, photo pending" cat, the same file the website shows. */
const PENDING_PHOTO = 'https://xjztzqwyzkfzvgizlucc.supabase.co/storage/v1/object/public/product-images/Photo_Pending.webp';

/** Shown for a product with no picture. `fallback` shows if the cat can't load (offline the first time). */
export function PendingPhoto({ className, fallback }: { className?: string; fallback: ReactNode }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <>{fallback}</>;
  return <img className={`pending-photo ${className ?? ''}`} src={PENDING_PHOTO} alt="" loading="lazy" onError={() => setBroken(true)} />;
}
