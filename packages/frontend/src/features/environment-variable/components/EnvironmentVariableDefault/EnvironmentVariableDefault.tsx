'use client';

import { useState } from 'react';
import { Info } from 'lucide-react';
import { Textbox } from '@/components/ui';
import { useT } from '@/i18n';
import { VALUE_MASK } from '../../mask';
import { hasNoValue, type EnvironmentVariable } from '../../types';
import styles from './EnvironmentVariableDefault.module.scss';
import { envValueSchema } from '@core/schemas/environment-variable';
import { fieldLimits } from '@/utils/validation';

const LIMITS = fieldLimits({ value: envValueSchema });

interface EnvironmentVariableDefaultProps {
  variable: EnvironmentVariable;
  inheritingCount: number;
  isRevealed: boolean;
  onToggleReveal: () => void;
  onSave: (value: string) => void;
}

export default function EnvironmentVariableDefault({
  variable,
  inheritingCount,
  isRevealed,
  onToggleReveal,
  onSave,
}: EnvironmentVariableDefaultProps) {
  const t = useT('variables');
  const [draft, setDraft] = useState<string | null>(null);

  const isMasked = variable.masked;
  // Muted "empty", so it does not read as a literal string somebody typed.
  const isUnset = variable.value === '' && !(isMasked && !isRevealed);
  const displayValue = isMasked && !isRevealed ? VALUE_MASK : isUnset ? t('empty') : variable.value;

  if (hasNoValue(variable)) {
    return (
      <section className={styles.section}>
        <div className={styles.banner}>
          <Info size={15} className={styles.bannerIcon} />
          <p className={styles.bannerText}>
            {variable.kind === 'file' ? t('fileHint', { fileName: variable.fileName ?? '' }) : t('secretHint')}
          </p>
        </div>
      </section>
    );
  }

  if (variable.value === null && draft === null) {
    return (
      <section className={styles.section}>
        <div className={styles.banner}>
          <Info size={15} className={styles.bannerIcon} />
          <p className={styles.bannerText}>
            {t('default.none')}
          </p>
          <button className={styles.linkButton} onClick={() => setDraft('')}>
            {t('default.set')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{t('default.title')}</h2>

      {draft === null ? (
        <div className={styles.valueBox}>
          <span className={isUnset ? styles.valueUnset : styles.value}>{displayValue}</span>
          <div className={styles.actions}>
            {isMasked && (
              <button className={styles.linkButton} onClick={onToggleReveal}>
                {isRevealed ? t('default.hide') : t('default.reveal')}
              </button>
            )}
            <button
              className={styles.linkButton}
              onClick={() => setDraft(variable.value ?? '')}
            >
              {t('edit')}
            </button>
          </div>
        </div>
      ) : (
        <div className={styles.editRow}>
          <Textbox.InputWrapper className={styles.editInput}>
            <Textbox.Input
              className={styles.monoInput}
              type={isMasked && !isRevealed ? 'password' : 'text'}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={t('modal.valuePlaceholder')}
              autoFocus
            />
          </Textbox.InputWrapper>
          <Textbox.Counter limit={LIMITS.value} value={draft ?? ''} />
          <button
            className="cta-button medium-button"
            onClick={() => {
              onSave(draft);
              setDraft(null);
            }}
          >
            {t('default.save')}
          </button>
          <button
            className="secondary-button medium-button"
            onClick={() => setDraft(null)}
          >
            {t('cancel')}
          </button>
        </div>
      )}

      {isMasked && <p className={styles.hint}>{t('maskedHint')}</p>}

      {variable.value !== null && (
        <p className={styles.hint}>
          {variable.serviceIds.length === 1
            ? t('default.inheritsSingle', { count: inheritingCount })
            : t('default.inherits', { count: inheritingCount, total: variable.serviceIds.length })}
          {inheritingCount === 1
            ? t('default.changesOne')
            : t('default.changesAll', { count: inheritingCount })}
        </p>
      )}
    </section>
  );
}
