"use client";

import { useState } from "react";
import { Calendar, Modal } from "@/components/ui";
import { intlLocale, useT } from "@/i18n";
import styles from "./RangeDialog.module.scss";

export type TimeRange = { from: number; to: number };

interface RangeDialogProps {
  initial: TimeRange;
  onApply: (range: TimeRange) => void;
  onClose: () => void;
}

const YEARS_BACK = 5;

const atMidnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const clockOf = (date: Date) =>
  `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;

function withClock(day: Date, clock: string): number {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes).getTime();
}

const formatPoint = (ms: number) =>
  new Date(ms).toLocaleString(intlLocale(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function RangeDialog({ initial, onApply, onClose }: RangeDialogProps) {
  const t = useT("history");
  const tCommon = useT("common");
  const [fromDay, setFromDay] = useState(() => atMidnight(new Date(initial.from)));
  const [toDay, setToDay] = useState(() => atMidnight(new Date(initial.to)));
  const [fromClock, setFromClock] = useState(() => clockOf(new Date(initial.from)));
  const [toClock, setToClock] = useState(() => clockOf(new Date(initial.to)));
  const [pickingEnd, setPickingEnd] = useState(false);

  const today = new Date();
  const earliest = new Date(today.getFullYear() - YEARS_BACK, today.getMonth(), today.getDate());

  // First click starts a new range, the second one closes it; a click before the start flips the two.
  const pickDay = (day: Date) => {
    if (!pickingEnd) {
      setFromDay(day);
      setToDay(day);
      setPickingEnd(true);
      return;
    }
    if (day < fromDay) {
      setToDay(fromDay);
      setFromDay(day);
    } else {
      setToDay(day);
    }
    setPickingEnd(false);
  };

  const from = withClock(fromDay, fromClock);
  const to = withClock(toDay, toClock);
  const isValid = !Number.isNaN(from) && !Number.isNaN(to) && from <= to;

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content className={styles.dialog}>
        <Modal.Header>
          <div>
            <h2 className={styles.title}>{t("range.title")}</h2>
            <p className={styles.lead}>
              {pickingEnd ? t("range.pickEnd") : t("range.pickStart")}
            </p>
          </div>
          <Modal.Close />
        </Modal.Header>
        <Modal.Body>
          <div className={styles.body}>
            <Calendar
              value={fromDay}
              range={{ from: fromDay, to: toDay }}
              min={earliest}
              max={today}
              onChange={pickDay}
              className={styles.calendar}>
              <Calendar.Header />
              <Calendar.Grid />
            </Calendar>
            <div className={styles.times}>
              <label className={styles.field}>
                <span className={styles.label}>{t("range.from")}</span>
                <input
                  type="time"
                  className={styles.input}
                  value={fromClock}
                  onChange={(e) => setFromClock(e.target.value)}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.label}>{t("range.to")}</span>
                <input
                  type="time"
                  className={styles.input}
                  value={toClock}
                  onChange={(e) => setToClock(e.target.value)}
                />
              </label>
              <p className={isValid ? styles.summary : styles.summaryError}>
                {isValid ? `${formatPoint(from)} – ${formatPoint(to)}` : t("range.invalid")}
              </p>
            </div>
          </div>
        </Modal.Body>
        <Modal.Footer>
          <button type="button" className="secondary-button medium-button" onClick={onClose}>
            {tCommon("action.cancel")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={!isValid}
            onClick={() => onApply({ from, to })}>
            {t("range.apply")}
          </button>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
