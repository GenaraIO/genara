"use client";

import { useState, type ReactNode } from "react";
import { Languages, Monitor, Moon, Sun } from "lucide-react";
import {
  LOCALES,
  LOCALE_NAMES,
  readChosenLocale,
  useT,
  writeChosenLocale,
  type Locale,
  type MessageKey,
} from "@/i18n";
import { Radio } from "@/components/ui";
import { negotiateLocale, reloadInNewLocale } from "@/i18n/locale";
import { THEME_ORDER, useThemeStore, type ThemePreference } from "@/store/themeStore";
import styles from "./AppearanceSection.module.scss";

type SettingsKey = MessageKey<"settings">;

const THEME_OPTIONS: Record<
  ThemePreference,
  { label: SettingsKey; hint: SettingsKey; icon: ReactNode }
> = {
  system: {
    label: "appearance.theme.system",
    hint: "appearance.theme.systemHint",
    icon: <Monitor size={15} />,
  },
  light: {
    label: "appearance.theme.light",
    hint: "appearance.theme.lightHint",
    icon: <Sun size={15} />,
  },
  dark: {
    label: "appearance.theme.dark",
    hint: "appearance.theme.darkHint",
    icon: <Moon size={15} />,
  },
};

type LanguageChoice = Locale | "auto";
const LANGUAGE_CHOICES: LanguageChoice[] = ["auto", ...LOCALES];

function MiniWindow({ theme }: { theme: "light" | "dark" }) {
  return (
    <div className={styles.window} data-theme={theme}>
      <span className={styles.windowRail} />
      <span className={styles.windowMain}>
        <span className={styles.windowBar} />
        <span className={styles.windowLine} />
        <span className={`${styles.windowLine} ${styles.windowLineShort}`} />
        <span className={styles.windowAccent} />
      </span>
    </div>
  );
}

function ThemePreview({ preference }: { preference: ThemePreference }) {
  if (preference !== "system") return <MiniWindow theme={preference} />;
  return (
    <div className={styles.split}>
      <MiniWindow theme="light" />
      <div className={styles.splitDark}>
        <MiniWindow theme="dark" />
      </div>
    </div>
  );
}

function LanguagePicker() {
  const t = useT("settings");
  const [chosen] = useState<LanguageChoice>(() => readChosenLocale() ?? "auto");
  const browserLocale =
    typeof navigator === "undefined" ? undefined : negotiateLocale(navigator.languages.join(","));

  const choose = (choice: LanguageChoice) => {
    if (choice === chosen) return;
    writeChosenLocale(choice === "auto" ? null : choice);
    // Every text, also the ones a store already holds, is rendered anew in the new language.
    reloadInNewLocale();
  };

  const labelOf = (choice: LanguageChoice) =>
    choice === "auto" ? t("appearance.language.auto") : LOCALE_NAMES[choice];
  const hintOf = (choice: LanguageChoice) =>
    choice === "auto"
      ? t("appearance.language.autoHint", {
          language: LOCALE_NAMES[browserLocale ?? "en"],
        })
      : t("appearance.language.fixedHint");

  return (
    <fieldset className={styles.group}>
      <legend className={styles.groupTitle}>{t("appearance.language.title")}</legend>
      <p className={styles.groupHint}>{t("appearance.language.hint")}</p>
      <div className={styles.options}>
        {LANGUAGE_CHOICES.map((choice) => {
          const selected = choice === chosen;
          return (
            <label
              key={choice}
              className={`${styles.option} ${styles.languageOption} ${selected ? styles.optionSelected : ""}`}>
              <Radio.Input
                name="language"
                value={choice}
                checked={selected}
                onChange={() => choose(choice)}
                className={styles.radio}
              />
              <span className={styles.optionText}>
                <span className={styles.optionLabel}>
                  {choice === "auto" && <Languages size={15} />}
                  {labelOf(choice)}
                </span>
                <span className={styles.optionHint}>{hintOf(choice)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export default function AppearanceSection() {
  const t = useT("settings");
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);

  return (
    <div className={styles.section}>
      <fieldset className={styles.group}>
        <legend className={styles.groupTitle}>{t("appearance.theme.title")}</legend>
        <p className={styles.groupHint}>{t("appearance.theme.hint")}</p>
        <div className={styles.options}>
          {THEME_ORDER.map((preference) => {
            const option = THEME_OPTIONS[preference];
            const selected = preference === theme;
            return (
              <label
                key={preference}
                className={`${styles.option} ${selected ? styles.optionSelected : ""}`}>
                <Radio.Input
                  name="theme"
                  value={preference}
                  checked={selected}
                  onChange={() => setTheme(preference)}
                  className={styles.radio}
                />
                <span className={styles.preview}>
                  <ThemePreview preference={preference} />
                </span>
                <span className={styles.optionText}>
                  <span className={styles.optionLabel}>
                    {option.icon}
                    {t(option.label)}
                  </span>
                  <span className={styles.optionHint}>{t(option.hint)}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <LanguagePicker />
    </div>
  );
}
