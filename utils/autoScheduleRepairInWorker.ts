import {
  repairGeneratedSchedule,
  type RepairScheduleOptions,
  type RepairScheduleResult,
} from "./autoScheduleRepair.ts";
import type { GeneratedScheduleEntry } from "./autoScheduleValidation.ts";
import {
  createRepairWorkerConfiguration,
  type RepairWorkerConflictMode,
  type RepairWorkerConfiguration,
  type RepairWorkerPreferenceRules,
  type RepairWorkerResponse,
} from "./autoScheduleRepairWorkerOptions.ts";

export async function repairGeneratedScheduleInWorker<
  T extends GeneratedScheduleEntry,
>(
  entries: T[],
  requiredEntries: T[],
  options: RepairScheduleOptions<T>,
  workerOptions: {
    additionalConflictMode: RepairWorkerConflictMode;
    preferenceRules?: RepairWorkerPreferenceRules;
    sectionConflictGroups?: Array<[string, string[]]>;
  },
): Promise<RepairScheduleResult<T>> {
  if (typeof Worker === "undefined") {
    return repairGeneratedSchedule(entries, requiredEntries, options);
  }

  let worker: Worker;
  try {
    worker = new Worker(
      new URL("./autoScheduleRepair.worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
  } catch {
    return repairGeneratedSchedule(entries, requiredEntries, options);
  }

  let configuration: RepairWorkerConfiguration;
  try {
    configuration = await createRepairWorkerConfiguration(
      entries,
      requiredEntries,
      options,
      workerOptions.additionalConflictMode,
      workerOptions.preferenceRules,
      workerOptions.sectionConflictGroups,
    );
  } catch (error) {
    worker.terminate();
    throw error;
  }

  return new Promise((resolve, reject) => {
    const finish = () => worker.terminate();
    worker.addEventListener(
      "message",
      (event: MessageEvent<RepairWorkerResponse<RepairScheduleResult<T>>>) => {
        finish();
        if (!event.data.success) {
          reject(new Error(event.data.error));
          return;
        }
        resolve(event.data.result);
      },
      { once: true },
    );
    worker.addEventListener(
      "error",
      (event) => {
        finish();
        reject(new Error(event.message || "Schedule repair worker failed."));
      },
      { once: true },
    );

    try {
      worker.postMessage({ entries, requiredEntries, configuration });
    } catch (error) {
      finish();
      reject(error);
    }
  });
}
