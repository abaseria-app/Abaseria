import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db } from '../lib/db';
import { shrinkReceipt } from '../lib/budgetStore';
import { deleteTripReceipt, saveTripReceipt } from '../lib/tripReceipts';

export function useBlobUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

interface Props {
  tripId: number;
  itemCount: number;
  onClose: () => void;
  /** Called once, after the last question. pantryAdd is null when there was nothing to ask about. */
  onDone: (pantryAdd: boolean | null) => void;
}

/** After End trip: keep a receipt photo? Then: add all items to the Pantry? One question at a time. */
export function EndTripQuestions({ tripId, itemCount, onClose, onDone }: Props) {
  const [step, setStep] = useState<'receipt' | 'pantry'>('receipt');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const receipt = useLiveQuery(() => db.tripReceipts.get(tripId), [tripId]);
  const url = useBlobUrl(receipt?.blob);
  const T = S.endTrip;

  function finish(pantryAdd: boolean | null) {
    if (busy) return;
    setBusy(true);
    onDone(pantryAdd);
  }
  const next = () => (itemCount > 0 ? setStep('pantry') : finish(null));

  // Saved as soon as it's taken: a low-memory phone can reload the page while the camera is open.
  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setFailed(false);
    try {
      await saveTripReceipt(tripId, await shrinkReceipt(file));
    } catch {
      setFailed(true);
    }
  }

  const camera = (label: string, className: string) => (
    <label className={className}>
      {label}
      <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => void pick(e.target)} />
    </label>
  );

  return (
    <div className="flow-overlay">
      <section className="flow-sheet" role="dialog" aria-modal="true" aria-label={step === 'receipt' ? T.receiptTitle : T.pantryTitle}>
        <div className="flow-top">
          <button className="link" onClick={onClose}>
            {T.back}
          </button>
        </div>
        {step === 'receipt' ? (
          <div className="flow-body">
            <h2>{T.receiptTitle}</h2>
            <p className="flow-sub">{T.receiptSub}</p>
            {url && <img className="receipt-shot" src={url} alt={T.photoAlt} />}
            {failed && <p className="flow-sub profile-error">{T.photoError}</p>}
            <div className="flow-options">
              {receipt ? (
                <>
                  <button className="flow-option on" onClick={next}>
                    {T.keep}
                  </button>
                  {camera(T.retake, 'flow-option')}
                  <button className="flow-option" onClick={() => void deleteTripReceipt(tripId)}>
                    {T.remove}
                  </button>
                </>
              ) : (
                <>
                  {camera(T.scan, 'flow-option on')}
                  <button className="flow-option" onClick={next}>
                    {T.noThanks}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flow-body">
            <h2>{T.pantryTitle}</h2>
            <p className="flow-sub">{T.pantrySub(itemCount)}</p>
            <div className="flow-options">
              <button className="flow-option on" disabled={busy} onClick={() => finish(true)}>
                {T.addAll}
              </button>
              <button className="flow-option" disabled={busy} onClick={() => finish(false)}>
                {T.notNow}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
