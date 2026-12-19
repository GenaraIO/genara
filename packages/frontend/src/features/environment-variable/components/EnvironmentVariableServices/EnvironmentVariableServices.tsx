'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Textbox } from '@/components/ui';
import type { ServiceResponse } from '@/features/service';
import { useT } from '@/i18n';
import { VALUE_MASK } from '../../mask';
import { hasNoValue, type EnvironmentVariable } from '../../types';
import styles from './EnvironmentVariableServices.module.scss';
import { envValueSchema } from '@core/schemas/environment-variable';
import { fieldLimits } from '@/utils/validation';

const LIMITS = fieldLimits({ value: envValueSchema });

interface EnvironmentVariableServicesProps {
  variable: EnvironmentVariable;
  services: ServiceResponse[];
  isRevealed: boolean;
  onSaveOverride: (serviceId: string, value: string) => void;
  onResetOverride: (serviceId: string) => void;
  onResetAll: () => void;
  onAddServices: (serviceIds: string[], value?: string) => void;
  onRemoveService: (serviceId: string) => void;
}

export default function EnvironmentVariableServices({
  variable,
  services,
  isRevealed,
  onSaveOverride,
  onResetOverride,
  onResetAll,
  onAddServices,
  onRemoveService,
}: EnvironmentVariableServicesProps) {
  const t = useT('variables');
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [addTarget, setAddTarget] = useState<string[] | null>(null);
  const [draft, setDraft] = useState('');

  const isMasked = variable.masked;
  const isSecret = hasNoValue(variable);
  const projectDefault = variable.value;
  const hasDefault = projectDefault !== null;

  const mask = (value: string) =>
    isMasked && !isRevealed ? VALUE_MASK : value;

  const shownDefault = (value: string) => (value === '' ? t('empty') : mask(value));

  const carrying = services.filter((service) =>
    variable.serviceIds.includes(service.id),
  );
  const missing = services.filter(
    (service) => !variable.serviceIds.includes(service.id),
  );
  const overrideCount = carrying.filter(
    (service) => variable.overrides[service.id] !== undefined,
  ).length;

  const startEditing = (serviceId: string, value: string) => {
    setAddTarget(null);
    setEditingServiceId(serviceId);
    setDraft(value);
  };

  const startAdding = (serviceIds: string[]) => {
    if (hasDefault || isSecret) {
      onAddServices(serviceIds);
      return;
    }
    setEditingServiceId(null);
    setAddTarget(serviceIds);
    setDraft('');
  };

  const closeEditors = () => {
    setEditingServiceId(null);
    setAddTarget(null);
  };

  const renderEditor = (
    title: string,
    hint: string,
    saveLabel: string,
    save: () => void,
  ) => (
    <div className={styles.editorRow}>
      <div className={styles.editorHeader}>
        <span className={styles.serviceName}>{title}</span>
        <span className={styles.editorHint}>{hint}</span>
      </div>

      <div className={styles.editorControls}>
        <Textbox.InputWrapper className={styles.editorInput}>
          <Textbox.Input
            className={styles.monoInput}
            type={isMasked && !isRevealed ? 'password' : 'text'}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('services.valuePlaceholder')}
            autoFocus
          />
        </Textbox.InputWrapper>
        <Textbox.Counter limit={LIMITS.value} value={draft ?? ''} />
        <button
          className="cta-button medium-button"
          onClick={() => {
            save();
            closeEditors();
          }}
        >
          {saveLabel}
        </button>
        <button
          className="secondary-button medium-button"
          onClick={closeEditors}
        >
          {t('cancel')}
        </button>
      </div>

      <div className={styles.editorFooter}>
        <span className={styles.editorDefault}>
          {t('services.projectDefault', {
            value: projectDefault === null ? t('notSet') : shownDefault(projectDefault),
          })}
        </span>
        {projectDefault !== null && (
          <button
            className={styles.linkButton}
            onClick={() => setDraft(projectDefault)}
          >
            {t('services.copyDefault')}
          </button>
        )}
      </div>
    </div>
  );

  const renderRow = (service: ServiceResponse) => {
    const override = variable.overrides[service.id];

    if (editingServiceId === service.id) {
      return (
        <div key={service.id}>
          {renderEditor(
            service.name,
            hasDefault ? t('services.stopsInheriting') : t('services.mayBeEmpty'),
            t('services.saveValue'),
            () => onSaveOverride(service.id, draft),
          )}
        </div>
      );
    }

    return (
      <div key={service.id} className={styles.row}>
        <span className={styles.serviceName}>
          {override !== undefined && <span className={styles.overrideMarker} />}
          {service.name}
        </span>

        {isSecret ? (
          <span className={styles.valueInherited}>{t('setAtDeployment')}</span>
        ) : override ? (
          <span className={styles.value}>{mask(override)}</span>
        ) : (
          <span className={styles.valueInherited}>
            {override === ''
              ? t('empty')
              : projectDefault !== null
                ? `↳ ${shownDefault(projectDefault)}`
                : t('notSet')}
          </span>
        )}

        <span className={styles.rowActions}>
          {!isSecret && (
            <button
              className={styles.linkButton}
              onClick={() => startEditing(service.id, override ?? '')}
            >
              {t('edit')}
            </button>
          )}
          {override !== undefined && hasDefault && (
            <button
              className={styles.linkButton}
              onClick={() => onResetOverride(service.id)}
            >
              {t('services.reset')}
            </button>
          )}
          <button
            className={styles.linkButton}
            onClick={() => onRemoveService(service.id)}
          >
            {t('services.remove')}
          </button>
        </span>
      </div>
    );
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>
          {t('services.has', { count: carrying.length })}
        </h2>
        {overrideCount > 0 && hasDefault && (
          <button className={styles.linkButton} onClick={onResetAll}>
            {t('services.resetAll')}
          </button>
        )}
      </div>

      <div className={styles.list}>
        {carrying.map(renderRow)}
        {carrying.length === 0 && (
          <p className={styles.empty}>
            {services.length === 0
              ? t('services.noServices')
              : t('services.noneCarry')}
          </p>
        )}
      </div>

      {missing.length > 0 && (
        <>
          <div
            className={`${styles.sectionHeader} ${styles.sectionHeaderSpaced}`}
          >
            <h2 className={styles.sectionTitle}>
              {t('services.notIn', { count: missing.length })}
            </h2>
            <button
              className={styles.linkButton}
              onClick={() => startAdding(missing.map((service) => service.id))}
            >
              {missing.length === 1
                ? t('services.addAll')
                : t('services.addAllMany', { count: missing.length })}
            </button>
          </div>

          {addTarget && (
            <div className={styles.list}>
              {renderEditor(
                addTarget.length === 1
                  ? (services.find((service) => service.id === addTarget[0])
                      ?.name ?? t('services.thisService'))
                  : t('services.count', { count: addTarget.length }),
                t('services.noDefault'),
                addTarget.length === 1
                  ? t('services.addOne')
                  : t('services.addMany', { count: addTarget.length }),
                () => onAddServices(addTarget, draft),
              )}
            </div>
          )}

          <div className={styles.chips}>
            {missing.map((service) => (
              <button
                key={service.id}
                type="button"
                className={styles.chip}
                onClick={() => startAdding([service.id])}
              >
                <Plus size={12} />
                {service.name}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
