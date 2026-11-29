import { repairGeneratedSchedule } from "./autoScheduleRepair.ts";
import type { GeneratedScheduleEntry } from "./autoScheduleValidation.ts";
import {
  createRepairScheduleOptionsFromWorkerConfiguration,
  type RepairWorkerRequest,
  type RepairWorkerResponse,
} from "./autoScheduleRepairWorkerOptions.ts";

const workerScope = globalThis as typeof globalThis & {
  postMessage: (message: RepairWorkerResponse<unknown>) => void;
};

workerScope.addEventListener(
  "message",
  (event: MessageEvent<RepairWorkerRequest<GeneratedScheduleEntry>>) => {
    try {
      const { entries, requiredEntries, configuration } = event.data;
      const options = createRepairScheduleOptionsFromWorkerConfiguration(
        requiredEntries,
        configuration,
      );
      const result = repairGeneratedSchedule(entries, requiredEntries, options);
      workerScope.postMessage({ success: true, result });
    } catch (error) {
      workerScope.postMessage({
        success: false,
        error:
          error instanceof Error ? error.message : "Schedule repair failed.",
      });
    }
  },
);

export {};