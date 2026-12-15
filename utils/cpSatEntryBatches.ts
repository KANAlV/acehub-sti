import type { CpSatSchedulingEntry } from "./cpSatSchedule";

export const MAX_CP_SAT_ENTRY_BATCH_BYTES = 1024 * 1024;
const MAX_CP_SAT_ENTRIES_PER_BATCH = 100;

export function createCpSatEntryBatches(
  entries: CpSatSchedulingEntry[],
  maxBatchBytes = MAX_CP_SAT_ENTRY_BATCH_BYTES,
): CpSatSchedulingEntry[][] | null {
  if (
    entries.length === 0 ||
    !Number.isInteger(maxBatchBytes) ||
    maxBatchBytes < 3
  ) {
    return null;
  }

  const encoder = new TextEncoder();
  const batches: CpSatSchedulingEntry[][] = [];
  let batch: CpSatSchedulingEntry[] = [];
  let batchBytes = 2;

  for (const entry of entries) {
    const serializedEntry = JSON.stringify(entry);
    if (typeof serializedEntry !== "string") return null;

    const entryBytes = encoder.encode(serializedEntry).byteLength;
    if (entryBytes + 2 > maxBatchBytes) return null;

    const nextBatchBytes = batchBytes + (batch.length > 0 ? 1 : 0) + entryBytes;
    if (
      batch.length > 0 &&
      (batch.length >= MAX_CP_SAT_ENTRIES_PER_BATCH ||
        nextBatchBytes > maxBatchBytes)
    ) {
      batches.push(batch);
      batch = [];
      batchBytes = 2;
    }

    batch.push(entry);
    batchBytes += (batch.length > 1 ? 1 : 0) + entryBytes;
  }

  if (batch.length > 0) batches.push(batch);
  return batches;
}
