'use client';

import type { ReactNode } from 'react';
import { useT } from '@/i18n';
import styles from './EnvironmentVariablesEmptyState.module.scss';

interface EnvironmentVariablesEmptyStateProps {
  serviceCount: number;
  onAddVariable: () => void;
  onImportEnv: () => void;
}

export default function EnvironmentVariablesEmptyState({
  serviceCount,
  onAddVariable,
  onImportEnv,
}: EnvironmentVariablesEmptyStateProps) {
  const t = useT('variables');
  const strong = (chunks: ReactNode) => <strong className={styles.emphasis}>{chunks}</strong>;
  const description =
    serviceCount === 0
      ? t.rich('emptyState.none', { strong })
      : serviceCount === 1
        ? t.rich('emptyState.one', { strong })
        : t.rich('emptyState.many', { strong }, { count: serviceCount });

  return (
    <div className={styles.box}>
      <div className={styles.content}>
        <h2 className={styles.title}>{t('emptyState.title')}</h2>
        <p className={styles.description}>{description}</p>
        <div className={styles.actions}>
          <button className="cta-button medium-button" onClick={onAddVariable}>
            {t('add')}
          </button>
          <button
            className="secondary-button medium-button"
            onClick={onImportEnv}
          >
            {t('importEnv')}
          </button>
        </div>
      </div>
    </div>
  );
}
