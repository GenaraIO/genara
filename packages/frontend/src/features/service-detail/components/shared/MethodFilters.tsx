"use client";

import { HTTP_METHODS } from "@core/utils/constants";
import type { EndpointRow } from "../../model";
import { useT } from "@/i18n";
import shared from "./shared.module.scss";

export type MethodFilter = "ALL" | (typeof HTTP_METHODS)[number];

export default function MethodFilters({
  rows,
  value,
  onChange,
}: {
  rows: EndpointRow[];
  value: MethodFilter;
  onChange: (value: MethodFilter) => void;
}) {
  const t = useT("serviceDetail");
  const options: MethodFilter[] = ["ALL", ...HTTP_METHODS];
  return (
    <div className={shared.chips} role="group" aria-label={t("methods.filter")}>
      {options.map((method) => {
        const count =
          method === "ALL" ? rows.length : rows.filter((row) => row.endpoint.method === method).length;
        const active = value === method;
        return (
          <button
            key={method}
            type="button"
            aria-pressed={active}
            className={`${shared.chip} ${shared.chipMono} ${active ? shared.chipActive : ""} ${
              count === 0 && method !== "ALL" ? shared.chipDim : ""
            }`}
            onClick={() => onChange(method)}>
            {method === "ALL" ? t("methods.all") : method}
            <span className={shared.chipCount}>{count}</span>
          </button>
        );
      })}
    </div>
  );
}
