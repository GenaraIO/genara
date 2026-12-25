'use client';

import { useMemo, useState } from 'react';
import { Checkbox, Modal, Switch, Textbox } from '@/components/ui';
import type { ServiceResponse } from '@/features/service';
import { useEntityForm } from '@/features/drafts';
import { envFileNameSchema, envKeySchema, envValueSchema } from '@core/schemas/environment-variable';
import { errorText, useT } from '@/i18n';
import { fieldLimits, validate } from '@/utils/validation';
import { z } from 'zod';
import { looksSensitive } from '../../parseEnv';
import DeleteVariableDialog from '../DeleteVariableDialog/DeleteVariableDialog';
import type {
  EnvironmentVariable,
  EnvironmentVariableDraft,
  EnvironmentVariableValueKind,
} from '../../types';
import styles from './EnvironmentVariableModal.module.scss';

const LIMITS = fieldLimits({ key: envKeySchema, value: envValueSchema });

const COLLAPSED_SERVICE_COUNT = 3;

const VALUE_KINDS: EnvironmentVariableValueKind[] = ['plaintext', 'secret', 'file'];

const draftSchema = z.object({ key: envKeySchema, value: envValueSchema });
const fileDraftSchema = z.object({ key: envKeySchema, value: envValueSchema, fileName: envFileNameSchema });

interface EnvironmentVariableModalProps {
  projectId: string;
  draftKey: string;
  projectName: string;
  services: ServiceResponse[];
  variables: EnvironmentVariable[];
  variable?: EnvironmentVariable;
  onClose: () => void;
  onSave: (draft: EnvironmentVariableDraft, id?: string) => Promise<void>;
}

export default function EnvironmentVariableModal({
  projectId,
  draftKey,
  projectName,
  services,
  variables,
  variable,
  onClose,
  onSave,
}: EnvironmentVariableModalProps) {
  const t = useT('variables');
  const form = useEntityForm({
    draftKey,
    onClose,
    failureCode: 'ERR_CLIENT_ENV_VAR_SAVE_FAILED',
  });
  const { draft, fieldErrors } = form;
  const [key, setKey] = draft.field('key', variable?.key ?? '');
  const [value, setValue] = draft.field('value', variable?.value ?? '');
  // A new variable has no kind until one is picked, so the key name still decides.
  const [kind, setKind] = draft.field<EnvironmentVariableValueKind | null>(
    'kind',
    variable?.kind ?? null,
  );
  const [fileName, setFileName] = draft.field('fileName', variable?.fileName ?? '');
  const [masked, setMasked] = draft.field<boolean | null>(
    'masked',
    variable ? variable.masked : null,
  );
  const [selectedIds, setSelectedIds] = draft.field<string[]>(
    'serviceIds',
    variable?.serviceIds ?? services.map((service) => service.id),
  );
  const [appliesToFutureServices, setAppliesToFutureServices] = draft.field(
    'appliesToFutureServices',
    variable?.appliesToFutureServices ?? true,
  );
  const [isExpanded, setIsExpanded] = useState(false);

  // Until the segmented control is touched, the key name picks the kind: a credential-looking key is a secret.
  const effectiveKind: EnvironmentVariableValueKind =
    kind ?? (looksSensitive(key) ? 'secret' : 'plaintext');
  const isFile = effectiveKind === 'file';
  // A secret and a file carry no value here: the deployment supplies it.
  const isSecret = effectiveKind === 'secret' || isFile;
  const effectiveMasked = !isSecret && (masked ?? false);

  const isKeyTaken = useMemo(() => {
    const trimmed = key.trim();
    if (!trimmed) return false;
    return variables.some(
      (other) => other.id !== variable?.id && other.key === trimmed,
    );
  }, [key, variables, variable?.id]);

  const keyError = isKeyTaken ? errorText('ERR_ENV_VAR_KEY_EXISTS') : fieldErrors.key;

  const allSelected =
    selectedIds.length === services.length && services.length > 0;
  const someSelected = selectedIds.length > 0;
  const visibleServices = isExpanded
    ? services
    : services.slice(0, COLLAPSED_SERVICE_COUNT);
  const hiddenCount = services.length - visibleServices.length;

  const toggleAll = () =>
    setSelectedIds(someSelected ? [] : services.map((service) => service.id));

  const toggleService = (serviceId: string) =>
    setSelectedIds((previous) =>
      previous.includes(serviceId)
        ? previous.filter((id) => id !== serviceId)
        : [...previous, serviceId],
    );

  const handleSave = async () => {
    const checked = isFile
      ? validate(fileDraftSchema, { key: key.trim(), value: '', fileName: fileName.trim() })
      : validate(draftSchema, { key: key.trim(), value: isSecret ? '' : value });
    if (!checked.success) {
      form.setFieldErrors(checked.errors);
      return;
    }

    await form.submit(() =>
      onSave(
        {
          key: checked.data.key,
          // Empty here means "no default"; a deliberate "" comes from the detail page or a "KEY=" import.
          value: isSecret || checked.data.value === '' ? null : checked.data.value,
          kind: effectiveKind,
          ...(isFile ? { fileName: fileName.trim() } : {}),
          masked: effectiveMasked,
          serviceIds: selectedIds,
          overrides: isSecret ? {} : (variable?.overrides ?? {}),
          appliesToFutureServices,
        },
        variable?.id,
      ),
    );
  };

  const canSave =
    key.trim().length > 0 && selectedIds.length > 0 && !isKeyTaken && !form.isSubmitting;

  const title = variable ? t('modal.edit') : t('modal.new');

  return (
    <Modal open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content label={title}>
        <Modal.Header>
          <Modal.Heading description={projectName}>{title}</Modal.Heading>
          <Modal.Close />
        </Modal.Header>

        <Modal.Body className={styles.body}>
          <Textbox.Root label={t('key')} errorText={keyError}>
            <Textbox.InputWrapper hasError={!!keyError}>
              <Textbox.Input
                className={styles.monoInput}
                placeholder="STRIPE_WEBHOOK_SECRET"
                value={key}
                onChange={(event) => {
                  setKey(event.target.value);
                  form.clearFieldError('key');
                }}
                aria-invalid={!!keyError}
                autoFocus
              />
            </Textbox.InputWrapper>
            <Textbox.Counter limit={LIMITS.key} />
          </Textbox.Root>

          <div className={styles.field}>
            <div className={styles.fieldHeader}>
              <span className={styles.fieldLabel}>{t('value')}</span>
              <div
                className={styles.segmented}
                role="group"
                aria-label={t('modal.valueKind')}
              >
                {VALUE_KINDS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`${styles.segment} ${
                      effectiveKind === option ? styles.segmentActive : ''
                    }`}
                    aria-pressed={effectiveKind === option}
                    onClick={() => setKind(option)}
                  >
                    {t(`kind.${option}`)}
                  </button>
                ))}
              </div>
            </div>
            {isFile ? (
              <>
                <Textbox.Root errorText={fieldErrors.fileName}>
                  <Textbox.InputWrapper hasError={!!fieldErrors.fileName}>
                    <Textbox.Input
                      className={styles.monoInput}
                      aria-label={t('modal.fileName')}
                      placeholder={t('modal.fileNamePlaceholder')}
                      value={fileName}
                      onChange={(event) => {
                        setFileName(event.target.value);
                        form.clearFieldError('fileName');
                      }}
                      aria-invalid={!!fieldErrors.fileName}
                    />
                  </Textbox.InputWrapper>
                </Textbox.Root>
                <p className={styles.hint}>{t('fileHint', { fileName: fileName.trim() || t('modal.fileNamePlaceholder') })}</p>
              </>
            ) : isSecret ? (
              <p className={styles.hint}>{t('secretHint')}</p>
            ) : (
              <>
                <Textbox.InputWrapper hasError={!!fieldErrors.value}>
                  <Textbox.Input
                    className={styles.monoInput}
                    type={effectiveMasked ? 'password' : 'text'}
                    value={value}
                    onChange={(event) => {
                      setValue(event.target.value);
                      form.clearFieldError('value');
                    }}
                    placeholder={t('modal.valuePlaceholder')}
                  />
                </Textbox.InputWrapper>
                <Textbox.Counter limit={LIMITS.value} value={value} />
                {fieldErrors.value && (
                  <p className={styles.fieldError}>{fieldErrors.value}</p>
                )}
                <Switch
                  label={t('modal.hideValue')}
                  checked={effectiveMasked}
                  onChange={(event) => setMasked(event.target.checked)}
                />
                {effectiveMasked && <p className={styles.hint}>{t('maskedHint')}</p>}
              </>
            )}
          </div>

          <div className={styles.field}>
            <div className={styles.fieldHeader}>
              <span className={styles.fieldLabel}>{t('modal.appliesTo')}</span>
              <button
                type="button"
                className={styles.linkButton}
                onClick={toggleAll}
              >
                {someSelected ? t('selectNone') : t('selectAll')}
              </button>
            </div>

            <div className={styles.serviceList}>
              <div className={styles.serviceRow}>
                <Checkbox className={styles.serviceCheckbox}>
                  <Checkbox.Input
                    checked={allSelected}
                    indeterminate={someSelected && !allSelected}
                    onChange={toggleAll}
                  />
                  <Checkbox.Indicator />
                  <Checkbox.Label>{t('allServices')}</Checkbox.Label>
                </Checkbox>
                <span className={styles.serviceMeta}>{services.length}</span>
              </div>

              {visibleServices.map((service) => (
                <div
                  key={service.id}
                  className={`${styles.serviceRow} ${styles.serviceRowNested}`}
                >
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

              {hiddenCount > 0 && (
                <button
                  type="button"
                  className={styles.expandRow}
                  onClick={() => setIsExpanded(true)}
                >
                  {t('modal.moreServices', { count: hiddenCount })}
                </button>
              )}
            </div>

            <Switch
              className={styles.futureSwitch}
              label={t('modal.future')}
              checked={appliesToFutureServices}
              onChange={(event) =>
                setAppliesToFutureServices(event.target.checked)
              }
            />
          </div>
        </Modal.Body>

        <Modal.Footer>
          <div className={styles.footerStack}>
            <p className={styles.summary}>
              <span className={styles.summaryStrong}>
                {t('modal.writes', { count: selectedIds.length })}
              </span>
            </p>
            <div className={styles.footerActions}>
              {variable && (
                <Modal.Delete disabled={form.isSubmitting}>
                  {(close) => (
                    <DeleteVariableDialog
                      projectId={projectId}
                      variable={variable}
                      serviceNameOf={(id) => services.find((service) => service.id === id)?.name ?? t('thisService')}
                      onClose={close}
                      onDeleted={form.close}
                    />
                  )}
                </Modal.Delete>
              )}
              <Modal.Actions>
                <button className="secondary-button medium-button" onClick={form.close}>
                  {t('cancel')}
                </button>
                <button
                  className="cta-button medium-button"
                  disabled={!canSave}
                  onClick={handleSave}
                >
                  {variable ? t('saveChanges') : t('modal.addTo', { count: selectedIds.length })}
                </button>
              </Modal.Actions>
            </div>
          </div>
        </Modal.Footer>
      </Modal.Content>
    </Modal>
  );
}
