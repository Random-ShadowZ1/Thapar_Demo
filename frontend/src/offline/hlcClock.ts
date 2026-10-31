import { HybridLogicalClock, type HLCTimestamp } from '@syncbridge/shared';
import { db, type SyncBridgeDatabase } from './db.js';
import { getDeviceId } from './deviceId.js';

/** All tabs share the persisted checkpoint; each tick/receive is serialized by IndexedDB. */
export async function tickClock(database: SyncBridgeDatabase = db, remote?: HLCTimestamp, physicalNow = Date.now()): Promise<HLCTimestamp> {
  const replicaId = getDeviceId();
  return database.transaction('rw', database.syncMetadata, async () => {
    const record = await database.syncMetadata.get('hlcCheckpoint');
    const checkpoint = record?.value as unknown as HLCTimestamp | undefined;
    const clock = new HybridLogicalClock(replicaId, checkpoint);
    const timestamp = remote ? clock.update(remote, physicalNow) : clock.now(physicalNow);
    await database.syncMetadata.put({ key: 'hlcCheckpoint', value: { ...timestamp }, updatedAt: new Date().toISOString() });
    return timestamp;
  });
}
