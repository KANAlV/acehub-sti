import type { ReactNode } from "react";

interface DeleteConfirmationDetailsProps {
  items: { label: string; value: ReactNode }[];
}

export default function DeleteConfirmationDetails({
  items,
}: DeleteConfirmationDetailsProps) {
  return (
    <dl className="mx-auto my-4 grid w-full max-w-prose grid-cols-1 gap-3 rounded-lg border border-red-200 bg-red-50/70 p-3 text-left sm:grid-cols-2 sm:p-4 dark:border-red-900/70 dark:bg-red-950/30">
      {items.map(({ label, value }) => (
        <div key={label} className="min-w-0">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-400">
            {label}
          </dt>
          <dd className="mt-1 break-words text-sm font-medium leading-5 text-gray-900 [overflow-wrap:anywhere] dark:text-gray-100">
            {value === null || value === undefined || value === ""
              ? "Unavailable"
              : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}