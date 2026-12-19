'use client';

import { useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import type { ServiceResponse } from '@/features/service';
import { useT, type Translate } from '@/i18n';
import { VALUE_MASK } from '../../mask';
import type {
  ImportConflictMode,
  ImportGroup,
  ImportPlan,
  ImportRow,
  ImportServiceEffect,
} from '../../importPlan';
import styles from './EnvImportReview.module.scss';

interface EnvImportReviewProps {
  plan: ImportPlan;
  sourceLabel: string;
  lineCount: number;
  targetServices: ServiceResponse[];
  services: ServiceResponse[];
  maskedKeys: string[];
  conflictMode: ImportConflictMode;
  onToggleSkip: (key: string) => void;
  onToggleMasked: (key: string) => void;
  onConflictModeChange: (mode: ImportConflictMode) => void;
}

const shortServiceName = (name: string) => name.replace(/\s*service$/i, '');

const listNames = (t: Translate<'variables'>, names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : t('review.namesAnd', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] });

const stateLabel = (t: Translate<'variables'>, state: ImportServiceEffect['state']) =>
  t(`review.state.${state}`);

export default function EnvImportReview({
  plan,
  sourceLabel,
  lineCount,
  targetServices,
  services,
  maskedKeys,
  conflictMode,
  onToggleSkip,
  onToggleMasked,
  onConflictModeChange,
}: EnvImportReviewProps) {
  const t = useT('variables');
  const formatServices = (count: number) => t('review.services', { count });
  const [isIdenticalOpen, setIsIdenticalOpen] = useState(false);
  const [openKeys, setOpenKeys] = useState<string[]>([]);

  const targetLabel =
    targetServices.length === services.length
      ? t('review.targetAll', { services: formatServices(services.length) })
      : t('review.targetSome', { count: targetServices.length, services: formatServices(services.length) });

  const nameOf = (serviceId: string) =>
    services.find((service) => service.id === serviceId)?.name ?? serviceId;

  const conflictServiceIds = [
    ...new Set(plan.conflicts.map((conflict) => conflict.serviceId)),
  ];
  const conflictKeys = [
    ...new Set(plan.conflicts.map((conflict) => conflict.key)),
  ];
  const conflictNames = conflictServiceIds.map((serviceId) =>
    shortServiceName(nameOf(serviceId)),
  );

  const toggleKey = (key: string) =>
    setOpenKeys((previous) =>
      previous.includes(key)
        ? previous.filter((open) => open !== key)
        : [...previous, key],
    );

  const renderRow = (group: ImportGroup) => (row: ImportRow) => {
    const isMasked = maskedKeys.includes(row.key);
    const shown = (value: string) => (isMasked ? VALUE_MASK : value);
    const isOpen = openKeys.includes(row.key);

    const differing = row.effects.filter(
      (effect) => effect.state === 'differs',
    );
    const currentValues = [
      ...new Set(differing.map((effect) => effect.currentValue as string)),
    ];
    const sameCount = row.effects.filter(
      (effect) => effect.state === 'same',
    ).length;
    const notSetCount = row.effects.filter(
      (effect) => effect.state === 'notSet',
    ).length;

    const meta =
      group === 'identical'
        ? t('review.sameIn', { services: formatServices(row.effects.length) })
        : group === 'created'
          ? sameCount > 0
            ? t('review.forSame', { services: formatServices(notSetCount), count: sameCount })
            : t('review.for', { target: targetLabel })
          : t('review.affected', { services: formatServices(row.writeCount) });

    return (
      <div
        key={row.key}
        className={row.isSkipped ? styles.rowSkipped : undefined}
      >
        <div className={styles.row}>
          <span className={styles.key}>{row.key}</span>

          <span className={styles.values}>
            {group === 'changed' &&
              (currentValues.length === 1 ? (
                <span className={styles.previousValue}>
                  {shown(currentValues[0])}
                </span>
              ) : (
                <span className={styles.previousMixed}>
                  {t('review.currentValues', { count: currentValues.length })}
                </span>
              ))}
            {group === 'changed' && <span className={styles.arrow}>→</span>}
            <span className={styles.value}>{shown(row.value)}</span>
          </span>

          <button
            type="button"
            className={styles.rowMeta}
            aria-expanded={isOpen}
            onClick={() => toggleKey(row.key)}
          >
            {meta}
            <ChevronDown
              size={13}
              className={isOpen ? styles.metaIconOpen : undefined}
            />
          </button>

          <span className={styles.rowActions}>
            {group === 'created' && (
              <button
                type="button"
                className={`${styles.maskedToggle} ${isMasked ? styles.maskedToggleActive : ''}`}
                aria-pressed={isMasked}
                onClick={() => onToggleMasked(row.key)}
              >
                <Lock size={11} />
                {t('review.masked')}
              </button>
            )}
            {group !== 'identical' && (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => onToggleSkip(row.key)}
              >
                {row.isSkipped ? t('review.include') : t('review.skip')}
              </button>
            )}
          </span>
        </div>

        {isOpen && (
          <ul className={styles.effectList}>
            {row.effects.map((effect) => (
              <li key={effect.serviceId} className={styles.effect}>
                <span className={styles.effectService}>
                  {nameOf(effect.serviceId)}
                </span>
                <span className={styles.effectValue}>
                  {effect.currentValue === undefined
                    ? '—'
                    : shown(effect.currentValue)}
                </span>
                <span className={styles[`effectState_${effect.state}`]}>
                  {stateLabel(t, effect.state)}
                  {effect.hasOwnValue && t('review.ownValue')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className={styles.card}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>{t('review.title')}</h2>
          <p className={styles.subtitle}>
            {t('review.subtitle', {
              source: sourceLabel,
              lines: t('review.lines', { count: lineCount }),
              target: targetLabel,
            })}
          </p>
        </div>
      </header>

      {plan.created.length > 0 && (
        <div className={styles.group}>
          <h3 className={styles.groupTitle}>
            <span className={styles.groupMarker} />
            {t('review.created', { count: plan.created.length })}
          </h3>
          <p className={styles.hint}>{t('maskedHint')}</p>
          <div className={styles.rows}>
            {plan.created.map(renderRow('created'))}
          </div>
        </div>
      )}

      {plan.changed.length > 0 && (
        <div className={styles.group}>
          <h3 className={styles.groupTitle}>
            <span className={styles.groupMarker} />
            {t('review.changed', { count: plan.changed.length })}
          </h3>
          <div className={styles.rows}>
            {plan.changed.map(renderRow('changed'))}
          </div>
        </div>
      )}

      {plan.identical.length > 0 && (
        <div className={styles.rows}>
          <button
            type="button"
            className={styles.disclosure}
            aria-expanded={isIdenticalOpen}
            onClick={() => setIsIdenticalOpen((open) => !open)}
          >
            <ChevronDown
              size={14}
              className={isIdenticalOpen ? styles.disclosureIconOpen : ''}
            />
            {t('review.identical', { count: plan.identical.length })}
            <span className={styles.disclosureKeys}>
              — {plan.identical.map((row) => row.key).join(', ')}
            </span>
          </button>

          {isIdenticalOpen && (
            <div className={styles.rows}>
              {plan.identical.map(renderRow('identical'))}
            </div>
          )}
        </div>
      )}

      {plan.conflicts.length > 0 && (
        <div className={styles.decision}>
          <div className={styles.decisionText}>
            <p className={styles.decisionTitle}>
              {t('review.conflictTitle', { count: conflictServiceIds.length })}
            </p>
            <p className={styles.decisionDetail}>
              {t.rich(
                'review.conflictDetail',
                { keys: (chunks) => <span className={styles.decisionKeys}>{chunks}</span> },
                {
                  count: conflictServiceIds.length,
                  names: listNames(t, conflictNames),
                  keys: conflictKeys.join(', '),
                },
              )}
            </p>
          </div>

          <div
            className={styles.choices}
            role="radiogroup"
            aria-label={t('review.ownValues')}
          >
            <button
              type="button"
              role="radio"
              aria-checked={conflictMode === 'keep'}
              className={`${styles.choice} ${conflictMode === 'keep' ? styles.choiceActive : ''}`}
              onClick={() => onConflictModeChange('keep')}
            >
              <span className={styles.choiceDot} />
              {t('review.keep')}
              <span className={styles.choiceHint}>{t('review.recommended')}</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={conflictMode === 'overwrite'}
              className={`${styles.choice} ${
                conflictMode === 'overwrite' ? styles.choiceActive : ''
              }`}
              onClick={() => onConflictModeChange('overwrite')}
            >
              <span className={styles.choiceDot} />
              {t('review.overwrite')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
