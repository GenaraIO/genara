'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { Checkbox, Textbox, useModalDialog } from '@/components/ui';
import type { ServiceResponse } from '@/features/service';
import { useT } from '@/i18n';
import styles from './EnvironmentVariableAddServices.module.scss';
import { envValueSchema } from '@core/schemas/environment-variable';
import { fieldLimits } from '@/utils/validation';

const LIMITS = fieldLimits({ value: envValueSchema });

interface EnvironmentVariableAddServicesProps {
  variableKey: string;
  services: ServiceResponse[];
  hasDefault: boolean;
  isMasked: boolean;
  onClose: () => void;
  onConfirm: (serviceIds: string[], value?: string) => void;
}

export default function EnvironmentVariableAddServices({
  variableKey,
  services,
  hasDefault,
  isMasked,
  onClose,
  onConfirm,
}: EnvironmentVariableAddServicesProps) {
  const t = useT('variables');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [value, setValue] = useState('');


  const allSelected =
    selectedIds.length === services.length && services.length > 0;

  const toggleAll = () =>
    setSelectedIds(allSelected ? [] : services.map((service) => service.id));

  const toggleService = (serviceId: string) =>
    setSelectedIds((previous) =>
      previous.includes(serviceId)
        ? previous.filter((id) => id !== serviceId)
        : [...previous, serviceId],
    );

  const dialog = useModalDialog(onClose);

  return (
    <dialog className={styles.backdrop} {...dialog}>
      <div
        className={styles.modal}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.header}>
          <div className={styles.headerText}>
            <h2 className={styles.title}>{t('add.title')}</h2>
            <p className={styles.subtitle}>{variableKey}</p>
          </div>
          <button
            className={styles.closeButton}
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={16} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.field}>
            <div className={styles.fieldHeader}>
              <span className={styles.fieldLabel}>
                {t('add.without')}
              </span>
              <button
                type="button"
                className={styles.linkButton}
                onClick={toggleAll}
              >
                {allSelected ? t('selectNone') : t('selectAll')}
              </button>
            </div>

            <div className={styles.serviceList}>
              {services.map((service) => (
                <div key={service.id} className={styles.serviceRow}>
                  <Checkbox className={styles.serviceCheckbox}>
                    <Checkbox.Input
                      checked={selectedIds.includes(service.id)}
                      onChange={() => toggleService(service.id)}
                    />
                    <Checkbox.Indicator />
                    <Checkbox.Label>{service.name}</Checkbox.Label>
                  </Checkbox>
                </div>
              ))}
            </div>
          </div>

          {hasDefault ? (
            <p className={styles.hint}>
              {t('add.inheritHint')}
            </p>
          ) : (
            <div className={styles.field}>
              <div className={styles.fieldHeader}>
                <span className={styles.fieldLabel}>{t('value')}</span>
              </div>
              <Textbox.InputWrapper>
                <Textbox.Input
                  className={styles.monoInput}
                  type={isMasked ? 'password' : 'text'}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  placeholder={t('modal.valuePlaceholder')}
                />
              </Textbox.InputWrapper>
              <Textbox.Counter limit={LIMITS.value} value={value} />
              <p className={styles.hint}>
                {t('add.noDefaultHint')}
              </p>
            </div>
          )}
        </div>

        <div className={styles.footer}>
          <button className="secondary-button small-button" onClick={onClose}>
            {t('cancel')}
          </button>
          <button
            className="cta-button small-button"
            disabled={selectedIds.length === 0}
            onClick={() => {
              onConfirm(selectedIds, hasDefault ? undefined : value);
              onClose();
            }}
          >
            {t('add.confirm', { count: selectedIds.length })}
          </button>
        </div>
      </div>
    </dialog>
  );
}
