"use client";

import { Button } from "flowbite-react";
import { useRouter } from "next/navigation";
import { HiCalendar } from "react-icons/hi";

interface NoActiveScheduleStateProps {
  title?: string;
  message?: string;
}

export default function NoActiveScheduleState({
  title = "No Active Schedule Available",
  message = "There is currently no active schedule published for your account. Please check back later or contact your department administrator once class assignments are finalized.",
}: NoActiveScheduleStateProps) {
  const router = useRouter();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center font-sans text-gray-900 dark:text-gray-100">
      <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm dark:border-gray-800 dark:bg-gray-800">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400">
          <HiCalendar className="h-7 w-7" />
        </div>
        <h2 className="mb-2 text-xl font-bold tracking-tight text-gray-900 dark:text-white">
          {title}
        </h2>
        <p className="mb-6 text-xs text-gray-500 dark:text-gray-400">
          {message}
        </p>
        <Button
          size="sm"
          color="alternative"
          className="w-full border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-white dark:hover:bg-gray-700"
          onClick={() => router.refresh()}
        >
          Refresh Status
        </Button>
      </div>

    </div>
  );
}
