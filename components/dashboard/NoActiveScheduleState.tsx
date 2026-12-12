"use client";

import { useMemo, useState } from "react";
import { Button } from "flowbite-react";
import { useRouter } from "next/navigation";
import { HiCalendar } from "react-icons/hi";
import { HiChevronLeft, HiChevronRight } from "react-icons/hi2";
import { usePhilippineHolidays } from "@/lib/philippine-holidays/usePhilippineHolidays";

interface NoActiveScheduleStateProps {
  title?: string;
  message?: string;
}

export default function NoActiveScheduleState({
  title = "No Active Schedule Available",
  message = "There is currently no active schedule published for your account. Please check back later or contact your department administrator once class assignments are finalized.",
}: NoActiveScheduleStateProps) {
  const router = useRouter();
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(
      visibleMonth.getFullYear(),
      visibleMonth.getMonth(),
      1,
    );
    const firstVisibleDay = new Date(
      firstOfMonth.getFullYear(),
      firstOfMonth.getMonth(),
      1 - firstOfMonth.getDay(),
    );

    return Array.from(
      { length: 42 },
      (_, index) =>
        new Date(
          firstVisibleDay.getFullYear(),
          firstVisibleDay.getMonth(),
          firstVisibleDay.getDate() + index,
        ),
    );
  }, [visibleMonth]);
  const holidayYears = useMemo(
    () => calendarDays.map((date) => date.getFullYear()),
    [calendarDays],
  );
  const {
    getHoliday,
    isLoading: isLoadingHolidays,
    hasError: holidayLookupError,
  } = usePhilippineHolidays(holidayYears);
  const monthLabel = visibleMonth.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const selectedHoliday = getHoliday(selectedDate);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 py-8 font-sans text-gray-900 dark:text-gray-100">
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

      <section className="w-full overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-4 dark:border-gray-700">
          <div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              Philippine holiday calendar
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Holidays are available even when no timetable is active.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setVisibleMonth(
                  (month) =>
                    new Date(month.getFullYear(), month.getMonth() - 1, 1),
                )
              }
              aria-label="Previous month"
              className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
            >
              <HiChevronLeft className="h-5 w-5" />
            </button>
            <span className="min-w-36 text-center font-semibold text-gray-900 dark:text-white">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() =>
                setVisibleMonth(
                  (month) =>
                    new Date(month.getFullYear(), month.getMonth() + 1, 1),
                )
              }
              aria-label="Next month"
              className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
            >
              <HiChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>

        {holidayLookupError ? (
          <p
            role="alert"
            className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            Holiday information is unavailable right now.
          </p>
        ) : isLoadingHolidays ? (
          <p
            role="status"
            className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400"
          >
            Loading Philippine holidays…
          </p>
        ) : null}

        <div className="grid grid-cols-7">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
            <div
              key={weekday}
              className="border-r border-b border-gray-200 bg-gray-50 py-3 text-center text-xs font-semibold tracking-wide text-gray-500 uppercase dark:border-gray-700 dark:bg-gray-900/50 dark:text-gray-400"
            >
              {weekday}
            </div>
          ))}
          {calendarDays.map((date) => {
            const holiday = getHoliday(date);
            const isCurrentMonth =
              date.getMonth() === visibleMonth.getMonth() &&
              date.getFullYear() === visibleMonth.getFullYear();
            const isSelected =
              date.getFullYear() === selectedDate.getFullYear() &&
              date.getMonth() === selectedDate.getMonth() &&
              date.getDate() === selectedDate.getDate();

            return (
              <button
                key={date.toISOString()}
                type="button"
                onClick={() => setSelectedDate(date)}
                title={holiday?.name}
                aria-label={`${date.toLocaleDateString(undefined, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                })}${holiday ? `, ${holiday.name} holiday` : ""}`}
                aria-pressed={isSelected}
                className={`flex min-h-20 flex-col items-center border-r border-b border-gray-200 p-2 text-sm focus:z-10 focus:ring-2 focus:ring-blue-500 focus:outline-none focus:ring-inset sm:min-h-24 dark:border-gray-700 ${
                  isSelected
                    ? "bg-blue-50 dark:bg-blue-900/30"
                    : holiday
                      ? "bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-900/40"
                      : "bg-white hover:bg-gray-50 dark:bg-gray-800 dark:hover:bg-gray-700/70"
                }`}
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full font-medium ${
                    isCurrentMonth
                      ? "text-gray-800 dark:text-gray-200"
                      : "text-gray-400 dark:text-gray-500"
                  }`}
                >
                  {date.getDate()}
                </span>
                {holiday && (
                  <span className="mt-1 line-clamp-2 text-center text-[10px] leading-tight font-medium text-amber-800 dark:text-amber-200">
                    {holiday.name}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {selectedHoliday && (
          <p className="border-t border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            {selectedHoliday.name} — {selectedDate.toLocaleDateString()}
          </p>
        )}
      </section>
    </div>
  );
}
