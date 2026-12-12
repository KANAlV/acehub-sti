"use client";

import { useEffect, useMemo, useState } from "react";
import type { PhilippineHoliday } from "./api";

interface HolidayLookupState {
  yearsKey: string;
  holidays: PhilippineHoliday[];
  isLoading: boolean;
  hasError: boolean;
}

function getDateKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function isHolidayList(value: unknown): value is PhilippineHoliday[] {
  return (
    Array.isArray(value) &&
    value.every(
      (holiday) =>
        typeof holiday === "object" &&
        holiday !== null &&
        typeof holiday.date === "string" &&
        typeof holiday.name === "string",
    )
  );
}

export function usePhilippineHolidays(years: number[]) {
  const yearsKey = Array.from(new Set(years))
    .sort((first, second) => first - second)
    .join(",");
  const [state, setState] = useState<HolidayLookupState>({
    yearsKey: "",
    holidays: [],
    isLoading: true,
    hasError: false,
  });

  useEffect(() => {
    const requestedYears = yearsKey.split(",").filter(Boolean).map(Number);
    const controller = new AbortController();
    setState({
      yearsKey,
      holidays: [],
      isLoading: true,
      hasError: false,
    });

    void Promise.all(
      requestedYears.map(async (year) => {
        const response = await fetch(`/api/holidays/${year}`, {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error("Holiday calendar could not be loaded.");
        }

        const holidays: unknown = await response.json();
        if (!isHolidayList(holidays)) {
          throw new Error("Holiday calendar returned invalid data.");
        }

        return holidays;
      }),
    )
      .then((holidayLists) => {
        setState({
          yearsKey,
          holidays: holidayLists.flat(),
          isLoading: false,
          hasError: false,
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;

        setState({
          yearsKey,
          holidays: [],
          isLoading: false,
          hasError: true,
        });
      });

    return () => controller.abort();
  }, [yearsKey]);

  const currentState =
    state.yearsKey === yearsKey
      ? state
      : { ...state, isLoading: true, hasError: false, holidays: [] };
  const holidaysByDate = useMemo(
    () =>
      new Map(currentState.holidays.map((holiday) => [holiday.date, holiday])),
    [currentState.holidays],
  );

  return {
    getHoliday: (date: Date) => holidaysByDate.get(getDateKey(date)) ?? null,
    isLoading: currentState.isLoading,
    hasError: currentState.hasError,
  };
}
