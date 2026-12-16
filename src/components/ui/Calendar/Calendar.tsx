"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { intlLocale, useLocale, useT } from "@/i18n";
import styles from "./Calendar.module.scss";

export type CalendarRange = { from: Date; to: Date };

interface CalendarContextValue {
  selected: Date;
  range?: CalendarRange;
  floor: Date;
  ceiling: Date;
  month: Date;
  focused: Date;
  setFocused: (date: Date) => void;
  goMonth: (delta: number) => void;
  moveFocus: (date: Date) => void;
  onChange: (date: Date) => void;
}

const CalendarContext = createContext<CalendarContextValue | undefined>(undefined);

function useCalendarContext() {
  const context = useContext(CalendarContext);
  if (!context) throw new Error("Calendar parts must be used within Calendar.Root");
  return context;
}

const atMidnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

const addMonths = (date: Date, months: number) =>
  new Date(date.getFullYear(), date.getMonth() + months, date.getDate());

const sameDay = (a: Date, b: Date) => a.getTime() === atMidnight(b).getTime();

/** Monday-first, so the weekday row reads Mo…Su like the rest of the product. */
const mondayIndex = (date: Date) => (date.getDay() + 6) % 7;

const clamp = (date: Date, min: Date, max: Date) => (date < min ? min : date > max ? max : date);

const weekdaysIn = (locale: string) =>
  Array.from({ length: 7 }, (_, index) => {
    const monday = new Date(2024, 0, 1 + index);
    return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(monday).slice(0, 2);
  });

const monthTitle = (date: Date, locale: string) =>
  new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(date);

export const formatCalendarDay = (date: Date, locale: string = intlLocale()) =>
  new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).format(date);

function weeksOf(month: Date): (Date | null)[][] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = Array.from({ length: mondayIndex(first) }, () => null);
  for (let day = 1; day <= total; day += 1) cells.push(new Date(month.getFullYear(), month.getMonth(), day));
  while (cells.length % 7 !== 0) cells.push(null);

  return Array.from({ length: cells.length / 7 }, (_, row) => cells.slice(row * 7, row * 7 + 7));
}

interface CalendarRootProps {
  value: Date;
  min: Date;
  max: Date;
  onChange: (date: Date) => void;
  // Marks the days between from and to; both ends render as selected.
  range?: CalendarRange;
  children: ReactNode;
  className?: string;
}

const CalendarRoot = ({ value, min, max, onChange, range, children, className = "" }: CalendarRootProps) => {
  const floor = atMidnight(min);
  const ceiling = atMidnight(max);

  const selected = clamp(atMidnight(value), floor, ceiling);
  const [focused, setFocused] = useState(selected);
  const [month, setMonth] = useState(() => new Date(selected.getFullYear(), selected.getMonth(), 1));

  const moveFocus = (next: Date) => {
    const target = clamp(next, floor, ceiling);
    setFocused(target);
    if (target.getMonth() !== month.getMonth() || target.getFullYear() !== month.getFullYear())
      setMonth(new Date(target.getFullYear(), target.getMonth(), 1));
  };

  const goMonth = (delta: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    setMonth(next);
    moveFocus(new Date(next.getFullYear(), next.getMonth(), Math.min(focused.getDate(), 28)));
  };

  return (
    <CalendarContext.Provider
      value={{ selected, range, floor, ceiling, month, focused, setFocused, goMonth, moveFocus, onChange }}>
      <div className={`${styles.calendar} ${className}`}>{children}</div>
    </CalendarContext.Provider>
  );
};
CalendarRoot.displayName = "CalendarRoot";

const CalendarHeader = () => {
  const { month, floor, ceiling, goMonth } = useCalendarContext();
  const t = useT("ui");
  const locale = intlLocale(useLocale());
  const canGoBack = new Date(month.getFullYear(), month.getMonth(), 0) >= floor;
  const canGoForward = new Date(month.getFullYear(), month.getMonth() + 1, 1) <= ceiling;

  return (
    <div className={styles.months}>
      <button
        type="button"
        className={styles.nav}
        aria-label={t("calendar.previousMonth")}
        disabled={!canGoBack}
        onClick={() => goMonth(-1)}>
        <ChevronLeft size={15} />
      </button>
      <span className={styles.monthLabel} aria-live="polite">
        {monthTitle(month, locale)}
      </span>
      <button
        type="button"
        className={styles.nav}
        aria-label={t("calendar.nextMonth")}
        disabled={!canGoForward}
        onClick={() => goMonth(1)}>
        <ChevronRight size={15} />
      </button>
    </div>
  );
};
CalendarHeader.displayName = "CalendarHeader";

const CalendarGrid = () => {
  const { selected, range, floor, ceiling, month, focused, setFocused, moveFocus, onChange } = useCalendarContext();
  const locale = intlLocale(useLocale());
  const gridRef = useRef<HTMLDivElement>(null);

  // Roving tabindex: refocus the tabbable cell after keyboard moves, but never steal focus from elsewhere.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || !grid.contains(document.activeElement)) return;
    grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
  }, [focused]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const jump: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => addDays(focused, -mondayIndex(focused)),
      End: () => addDays(focused, 6 - mondayIndex(focused)),
      PageUp: () => addMonths(focused, -1),
      PageDown: () => addMonths(focused, 1),
    };
    const next = jump[e.key];
    if (next) {
      e.preventDefault();
      moveFocus(next());
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onChange(focused);
    }
  };

  const rangeFrom = range ? atMidnight(range.from) : null;
  const rangeTo = range ? atMidnight(range.to) : null;

  const dayClass = (day: Date, isSelected: boolean) => {
    if (isSelected) return `${styles.day} ${styles.dayOn}`;
    if (rangeFrom && rangeTo && day > rangeFrom && day < rangeTo) return `${styles.day} ${styles.dayInRange}`;
    return styles.day;
  };

  return (
    <div ref={gridRef} role="grid" aria-label={monthTitle(month, locale)} className={styles.grid} onKeyDown={onKeyDown}>
      <div role="row" className={styles.weekdays}>
        {weekdaysIn(locale).map((weekday) => (
          <span key={weekday} role="columnheader" className={styles.weekday}>
            {weekday}
          </span>
        ))}
      </div>

      {weeksOf(month).map((week, index) => (
        <div role="row" className={styles.week} key={index}>
          {week.map((day, cell) => {
            if (!day) return <span role="gridcell" className={styles.blank} key={cell} />;
            const outOfRange = day < floor || day > ceiling;
            const isSelected = range
              ? sameDay(day, range.from) || sameDay(day, range.to)
              : sameDay(day, selected);
            return (
              <span role="gridcell" key={cell}>
                <button
                  type="button"
                  className={dayClass(day, isSelected)}
                  tabIndex={sameDay(day, focused) ? 0 : -1}
                  aria-selected={isSelected}
                  aria-label={formatCalendarDay(day, locale)}
                  onFocus={() => setFocused(day)}
                  onClick={() => !outOfRange && onChange(day)}
                  disabled={outOfRange}>
                  {day.getDate()}
                </button>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
};
CalendarGrid.displayName = "CalendarGrid";

const CalendarFooter = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`${styles.foot} ${className}`}>{children}</div>
);
CalendarFooter.displayName = "CalendarFooter";

const Calendar = Object.assign(CalendarRoot, {
  Root: CalendarRoot,
  Header: CalendarHeader,
  Grid: CalendarGrid,
  Footer: CalendarFooter,
});

export default Calendar;
