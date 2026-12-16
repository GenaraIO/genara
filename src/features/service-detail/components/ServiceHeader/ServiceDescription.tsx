"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import styles from "./ServiceHeader.module.scss";
import shared from "../shared/shared.module.scss";

function useOverflows(text: string) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  return { ref, overflowing };
}

export default function ServiceDescription({ text }: { text: string }) {
  const t = useT("serviceDetail");
  const [open, setOpen] = useState(false);
  const { ref, overflowing } = useOverflows(text);

  return (
    <div className={styles.descriptionBlock}>
      <p ref={ref} className={`${styles.description} ${open ? "" : styles.descriptionClamped}`}>
        {text}
      </p>
      {(overflowing || open) && (
        <button type="button" className={shared.linkButton} onClick={() => setOpen((value) => !value)}>
          {open ? t("header.showLess") : t("header.showMore")}
        </button>
      )}
    </div>
  );
}
