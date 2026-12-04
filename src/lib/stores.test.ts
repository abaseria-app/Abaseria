import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { STORE_CHAINS, db } from './db';

describe('store list', () => {
  it('offers the new chains and no longer Ministop', () => {
    for (const c of ["Uncle John's", 'DALI', 'O!Save', 'AllDay', 'Savemore', 'Walter Mart', 'S&R', 'Landers']) expect(STORE_CHAINS).toContain(c);
    expect(STORE_CHAINS).not.toContain('Ministop');
  });
  it('renames Ministop stores saved on the phone', async () => {
    db.close();
    await Dexie.delete(db.name);
    const old = new Dexie(db.name);
    old.version(8).stores({ trips: '++id, testerId, startedAt, endedAt, branchUuid', branches: '++id, &uuid, chain' });
    await old.table('branches').add({ uuid: 'a', chain: 'Ministop', name: 'Anabu' });
    await old.table('trips').add({ chain: 'Ministop' });
    old.close();
    await db.open();
    expect((await db.branches.toArray()).map((b) => b.chain)).toEqual(["Uncle John's"]);
    expect((await db.trips.toArray())[0].chain).toBe("Uncle John's");
  });
});
