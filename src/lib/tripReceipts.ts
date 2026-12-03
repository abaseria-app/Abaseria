import { db } from './db';

export const RECEIPT_KEEP_DAYS = 90;
const DAY_MS = 86_400_000;

/** The day a receipt photo is deleted. */
export const receiptExpiry = (takenAt: string) => new Date(Date.parse(takenAt) + RECEIPT_KEEP_DAYS * DAY_MS);

export const receiptExpired = (takenAt: string, now: Date = new Date()) => receiptExpiry(takenAt).getTime() <= now.getTime();

export const saveTripReceipt = (tripId: number, blob: Blob) => db.tripReceipts.put({ tripId, blob, takenAt: new Date().toISOString() });

export const deleteTripReceipt = (tripId: number) => db.tripReceipts.delete(tripId);

/** Deletes photos older than 90 days. The trip, its total and its items are never touched. */
export async function purgeOldReceipts(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - RECEIPT_KEEP_DAYS * DAY_MS).toISOString();
  return db.tripReceipts.where('takenAt').belowOrEqual(cutoff).delete();
}
