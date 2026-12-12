import { NextResponse } from "next/server";
import { getPhilippineHolidays } from "@/lib/philippine-holidays/api";

export const revalidate = 3600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ year: string }> },
) {
  const { year: yearParam } = await params;
  const year = Number(yearParam);
  if (
    !/^\d{4}$/.test(yearParam) ||
    !Number.isInteger(year) ||
    year < 1900 ||
    year > 2100
  ) {
    return NextResponse.json(
      { error: "A valid holiday calendar year is required." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const holidays = await getPhilippineHolidays(year);
    return NextResponse.json(holidays, {
      headers: { "Cache-Control": "public, max-age=3600" },
    });
  } catch (error) {
    console.error("Failed to retrieve Philippine holidays:", error);
    return NextResponse.json(
      { error: "The Philippine holiday calendar is temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
