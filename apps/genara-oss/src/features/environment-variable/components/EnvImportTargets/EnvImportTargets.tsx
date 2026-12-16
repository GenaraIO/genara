'use client';

import { useState } from 'react';
import { Checkbox } from '@/components/ui';
import type { ServiceResponse } from '@/features/service';
import { useT } from '@/i18n';
import type { EnvironmentVariable } from '../../types';
import styles from './EnvImportTargets.module.scss';

const COLLAPSED_SERVICE_COUNT = 8;

interface EnvImportTargetsProps {
  services: ServiceResponse[];
  variables: EnvironmentVariable[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}

export default function EnvImportTargets({
  services,
  variables,
  selectedIds,
  onChange,
}: EnvImportTargetsProps) {
  const t = useT('variables');
  const [isExpanded, setIsExpanded] = useState(false);

  const allSelected =
    selectedIds.length === services.length && services.length > 0;
  const visibleServices = isExpanded
    ? services
    : services.slice(0, COLLAPSED_SERVICE_COUNT);
  const hiddenServices = services.slice(visibleServices.length);

  const keyCountFor = (serviceId: string) =>
    variables.filter((variable) => variable.serviceIds.includes(serviceId))
      .length;

  const toggleService = (serviceId: string) =>
    onChange(
      selectedIds.includes(serviceId)
        ? selectedIds.filter((id) => id !== serviceId)
        : [...selectedIds, serviceId],
    );

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <span className={styles.selectionCount}>
          {t('targets.selected', { count: selectedIds.length, total: services.length })}
        </span>
      </div>

      <div className={styles.list}>
        <div className={styles.row}>
          <Checkbox className={styles.rowCheckbox}>
            <Checkbox.Input
              checked={allSelected}
              indeterminate={selectedIds.length > 0 && !allSelected}
              onChange={() =>
                onChange(
                  allSelected ? [] : services.map((service) => service.id),
                )
              }
            />
            <Checkbox.Indicator />
            <Checkbox.Label>{t('allServices')}</Checkbox.Label>
          </Checkbox>
          <span className={styles.rowMeta}>{services.length}</span>
        </div>

        {visibleServices.map((service) => {
          const keyCount = keyCountFor(service.id);

          return (
            <div
              key={service.id}
              className={`${styles.row} ${styles.rowNested}`}
            >
              <Checkbox className={styles.rowCheckbox}>
                <Checkbox.Input
                  checked={selectedIds.includes(service.id)}
                  onChange={() => toggleService(service.id)}
                />
                <Checkbox.Indicator />
                <Checkbox.Label>{service.name}</Checkbox.Label>
              </Checkbox>
              {keyCount > 0 && (
                <span className={styles.rowMeta}>{keyCount}</span>
              )}
            </div>
          );
        })}

        {hiddenServices.length > 0 && (
          <button
            type="button"
            className={styles.expandRow}
            onClick={() => setIsExpanded(true)}
          >
            + {hiddenServices.map((service) => service.name).join(', ')}
          </button>
        )}
      </div>
    </section>
  );
}
