'use client';

import Link from 'next/link';
import {
  ChevronRight,
  Copy,
  Lock,
  MoreVertical,
  Pencil,
  Trash2,
} from 'lucide-react';
import { ContextMenu } from '@/components/ui';
import type { ServiceResponse } from '@/features/service';
import { useT } from '@/i18n';
import { VALUE_MASK } from '../../mask';
import { hasNoValue, type EnvironmentVariable } from '../../types';
import styles from './EnvironmentVariablesTable.module.scss';

const VISIBLE_CHIP_COUNT = 2;

interface EnvironmentVariablesTableProps {
  variables: EnvironmentVariable[];
  services: ServiceResponse[];
  hrefFor: (variable: EnvironmentVariable) => string;
  onRename: (variable: EnvironmentVariable) => void;
  onDuplicate: (variable: EnvironmentVariable) => void;
  onDelete: (variable: EnvironmentVariable) => void;
}

const shortServiceName = (name: string) => name.replace(/\s*service$/i, '');

export default function EnvironmentVariablesTable({
  variables,
  services,
  hrefFor,
  onRename,
  onDuplicate,
  onDelete,
}: EnvironmentVariablesTableProps) {
  const t = useT('variables');
  return (
    <div className={styles.table}>
      <div className={styles.tableHeader}>
        <span className={styles.tableHeaderCell}>{t('key')}</span>
        <span className={styles.tableHeaderCell}>{t('table.default')}</span>
        <span className={styles.tableHeaderCell}>{t('table.ownIn')}</span>
        <span />
        <span />
      </div>

      {variables.map((variable) => {
        const owning = services.filter(
          (service) => variable.overrides[service.id] !== undefined,
        );
        const visible = owning.slice(0, VISIBLE_CHIP_COUNT);
        const hiddenCount = owning.length - visible.length;

        return (
          <Link
            key={variable.id}
            href={hrefFor(variable)}
            className={styles.row}
          >
            <span className={styles.keyCell}>
              {variable.key}
              {(hasNoValue(variable) || variable.masked) && (
                <span
                  className={styles.lockIcon}
                  title={variable.kind === 'file' ? t('fileHint', { fileName: variable.fileName ?? '' }) : variable.kind === 'secret' ? t('secretHint') : t('maskedHint')}
                >
                  <Lock size={12} />
                </span>
              )}
            </span>

            {hasNoValue(variable) ? (
              <span className={styles.valueCellUnset} data-label={t('table.default')}>{t('setAtDeployment')}</span>
            ) : variable.value === null ? (
              <span className={styles.valueCellUnset} data-label={t('table.default')}>{t('notSet')}</span>
            ) : variable.value === '' ? (
              <span className={styles.valueCellUnset} data-label={t('table.default')}>{t('empty')}</span>
            ) : (
              <span className={styles.valueCell} data-label={t('table.default')}>
                {variable.masked ? VALUE_MASK : variable.value}
              </span>
            )}

            {owning.length === 0 ? (
              <span className={styles.inheritCell} data-label={t('table.ownIn')}>
                {t('table.inheritAll', { count: variable.serviceIds.length })}
              </span>
            ) : (
              <span className={styles.chips} data-label={t('table.ownIn')}>
                {visible.map((service) => (
                  <span key={service.id} className={styles.chip}>
                    {shortServiceName(service.name)}
                  </span>
                ))}
                {hiddenCount > 0 && (
                  <span className={`${styles.chip} ${styles.chipMore}`}>
                    {t('table.more', { count: hiddenCount })}
                  </span>
                )}
              </span>
            )}

            <span
              className={styles.actionsCell}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
            >
              <ContextMenu>
                <ContextMenu.Trigger trigger="click" align="end">
                  <button className={styles.menuButton} aria-label={t('table.options')}>
                    <MoreVertical size={15} />
                  </button>
                </ContextMenu.Trigger>
                <ContextMenu.Content>
                  <ContextMenu.Item
                    icon={<Pencil size={13} />}
                    onClick={() => onRename(variable)}
                  >
                    {t('table.rename')}
                  </ContextMenu.Item>
                  <ContextMenu.Item
                    icon={<Copy size={13} />}
                    onClick={() => onDuplicate(variable)}
                  >
                    {t('table.duplicate')}
                  </ContextMenu.Item>
                  <ContextMenu.Separator />
                  <ContextMenu.DestructiveItem
                    icon={<Trash2 size={13} />}
                    onClick={() => onDelete(variable)}
                  >
                    {t('deleteVariable')}
                  </ContextMenu.DestructiveItem>
                </ContextMenu.Content>
              </ContextMenu>
            </span>

            <ChevronRight size={16} className={styles.chevron} />
          </Link>
        );
      })}

      {variables.length === 0 && (
        <p className={styles.empty}>{t('table.noMatch')}</p>
      )}
    </div>
  );
}
