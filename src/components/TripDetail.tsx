import { useLiveQuery } from 'dexie-react-hooks';
import { S } from '../strings';
import { db, storeName } from '../lib/db';
import { formatPeso } from '../lib/money';
import { deleteTripReceipt, receiptExpiry } from '../lib/tripReceipts';
import { useBlobUrl } from './EndTripQuestions';

const dayFmt = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });

/** One past trip: date, total, its items, and the receipt photo while it's still kept. */
export function TripDetail({ tripId, onClose }: { tripId: number; onClose: () => void }) {
  const info = useLiveQuery(async () => {
    const [trip, items, receipt] = await Promise.all([db.trips.get(tripId), db.items.where('tripId').equals(tripId).toArray(), db.tripReceipts.get(tripId)]);
    return { trip, items: items.filter((i) => !i.removed), receipt };
  }, [tripId]);
  const url = useBlobUrl(info?.receipt?.blob);
  if (!info?.trip) return null;
  const { trip, items, receipt } = info;
  const total = trip.receiptTotalCentavos ?? items.reduce((s, i) => s + i.lineTotalCentavos, 0);
  const T = S.tripDetail;

  return (
    <div className="flow-overlay">
      <section className="flow-sheet" role="dialog" aria-modal="true" aria-label={storeName(trip)}>
        <div className="flow-top">
          <button className="link" onClick={onClose}>
            {T.close}
          </button>
        </div>
        <div className="flow-body">
          <h2>{formatPeso(total)}</h2>
          <p className="flow-sub">
            {storeName(trip)} · {dayFmt.format(new Date(trip.startedAt))}
          </p>
          {items.length === 0 ? (
            <p className="flow-sub">{T.noItems}</p>
          ) : (
            <ul className="trip-list">
              {items.map((i) => (
                <li key={i.id}>
                  <span>
                    <strong>{i.label}</strong>
                    <small>{i.weightGrams ? `${i.weightGrams / 1000} kg` : `× ${i.quantity}`}</small>
                  </span>
                  <strong>{formatPeso(i.lineTotalCentavos)}</strong>
                </li>
              ))}
            </ul>
          )}
          {receipt && url ? (
            <>
              <img className="receipt-shot full" src={url} alt={S.endTrip.photoAlt} />
              <p className="flow-sub small">{T.until(dayFmt.format(receiptExpiry(receipt.takenAt)))}</p>
              <button className="link danger" onClick={() => window.confirm(T.deleteAsk) && void deleteTripReceipt(tripId)}>
                {T.deletePhoto}
              </button>
            </>
          ) : (
            <p className="flow-sub small">{T.noPhoto}</p>
          )}
        </div>
      </section>
    </div>
  );
}
