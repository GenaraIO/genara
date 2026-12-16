'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui';
import { useProjectId } from '@/features/project';
import { useServices } from '@/features/service';
import {
  EnvironmentVariableAddServices,
  EnvironmentVariableDefault,
  EnvironmentVariableServices,
  DeleteVariableDialog,
  useEnvironmentVariable,
  useEnvironmentVariableMutations,
  type EnvironmentVariable,
  type UpdateEnvironmentVariableRequest,
} from '@/features/environment-variable';
import { toast } from '@/store/toastStore';
import { apiErrorMessage } from '@/utils/apiError';
import { ROUTES, useAppRouter } from '@/utils/routes';
import { useProjectAddress } from '@/features/project';
import { useT } from '@/i18n';
import styles from './page.module.scss';

interface PageProps {
  params: Promise<{ projectSlug: string; variableKey: string }>;
}

const draftOf = (variable: EnvironmentVariable) => ({
  key: variable.key,
  value: variable.value,
  kind: variable.kind,
  masked: variable.masked,
  appliesToFutureServices: variable.appliesToFutureServices,
  serviceIds: variable.serviceIds,
  overrides: variable.overrides,
});

export default function EnvironmentVariableDetailPage({ params }: PageProps) {
  const { projectSlug, variableKey } = use(params);
  const t = useT('variables');
  const { ref } = useProjectAddress(projectSlug);
  const key = decodeURIComponent(variableKey);

  const projectId = useProjectId();
  const router = useAppRouter();
  const { data: services = [] } = useServices(projectId);
  const { data: variable, isPending } = useEnvironmentVariable(projectId, key);
  const { update } = useEnvironmentVariableMutations(projectId);

  const [isRevealed, setIsRevealed] = useState(false);
  const [pendingDefault, setPendingDefault] = useState<string | null>(null);
  const [isAddingServices, setIsAddingServices] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const backHref = ROUTES.projectEnvironmentVariables(ref);

  if (!variable) {
    if (isPending) return <div className={styles.container} />;
    return (
      <div className={styles.container}>
        <nav className={styles.breadcrumb}>
          <Link href={backHref}>{t('title')}</Link>
          <span className={styles.breadcrumbSeparator}>/</span>
          <span className={styles.breadcrumbCurrent}>{key}</span>
        </nav>
        <p className={styles.notFound}>
          {t('notInProject')}{' '}
          <Link href={backHref}>{t('backToList')}</Link>
        </p>
      </div>
    );
  }

  const inheritingCount = variable.serviceIds.filter(
    (serviceId) => variable.overrides[serviceId] === undefined,
  ).length;

  const missingServices = services.filter(
    (service) => !variable.serviceIds.includes(service.id),
  );

  const save = async (data: UpdateEnvironmentVariableRequest) => {
    try {
      await update.mutateAsync({ id: variable.id, data });
      return true;
    } catch (e) {
      toast.error(apiErrorMessage(e, 'ERR_CLIENT_ENV_VAR_SAVE_FAILED'));
      return false;
    }
  };

  const withUndo = async (
    message: string,
    data: UpdateEnvironmentVariableRequest,
  ) => {
    const snapshot = draftOf(variable);
    if (!(await save(data))) return;
    toast.success(message, {
      action: {
        label: t('undo'),
        onClick: () => update.mutate({ id: variable.id, data: snapshot }),
      },
    });
  };

  const nameOf = (serviceId: string) =>
    services.find((service) => service.id === serviceId)?.name ??
    t('thisService');

  const handleAddServices = (serviceIds: string[], value?: string) =>
    withUndo(
      serviceIds.length === 1
        ? t('addedOne', { name: nameOf(serviceIds[0]) })
        : t('addedMany', { count: serviceIds.length }),
      {
        serviceIds: [...variable.serviceIds, ...serviceIds],
        overrides:
          value === undefined
            ? undefined
            : {
                ...variable.overrides,
                ...Object.fromEntries(
                  serviceIds.map((serviceId) => [serviceId, value]),
                ),
              },
      },
    );

  return (
    <div className={styles.container}>
      {pendingDefault !== null && (
        <ConfirmDialog
          title={t('changeDefaultTitle')}
          message={t('changeDefaultMessage', { count: inheritingCount })}
          confirmLabel={t('changeServices', { count: inheritingCount })}
          cancelLabel={t('keepOld')}
          tone="neutral"
          onCancel={() => setPendingDefault(null)}
          onConfirm={() => {
            void save({ value: pendingDefault });
            setPendingDefault(null);
          }}
        />
      )}

      {isDeleting && (
        <DeleteVariableDialog
          projectId={projectId}
          variable={variable}
          serviceNameOf={nameOf}
          onClose={() => setIsDeleting(false)}
          onDeleted={() => router.toProjectEnvironmentVariables(ref)}
        />
      )}

      {isAddingServices && (
        <EnvironmentVariableAddServices
          variableKey={variable.key}
          services={missingServices}
          hasDefault={variable.kind === 'secret' || variable.value !== null}
          isMasked={variable.masked}
          onClose={() => setIsAddingServices(false)}
          onConfirm={handleAddServices}
        />
      )}

      <nav className={styles.breadcrumb}>
        <Link href={backHref}>{t('title')}</Link>
        <span className={styles.breadcrumbSeparator}>/</span>
        <span className={styles.breadcrumbCurrent}>{variable.key}</span>
      </nav>

      <header className={styles.header}>
        <h1 className={styles.title}>{variable.key}</h1>
        {variable.kind === 'secret' && (
          <span className={styles.maskedBadge} title={t('secretHint')}>
            <Lock size={12} />
            {t('secret')}
          </span>
        )}
        {variable.masked && (
          <span className={styles.maskedBadge} title={t('maskedHint')}>
            <Lock size={12} />
            {t('masked')}
          </span>
        )}

        <div className={styles.headerActions}>
          <span className={styles.scope}>
            {t('appliesTo', { applied: variable.serviceIds.length, count: services.length })}
          </span>
          {missingServices.length > 0 && (
            <button
              className="cta-button small-button"
              onClick={() => setIsAddingServices(true)}
            >
              <Plus size={14} />
              {t('addServices')}
            </button>
          )}
          <button
            className={`secondary-button small-button ${styles.deleteButton}`}
            onClick={() => setIsDeleting(true)}
          >
            <Trash2 size={14} />
            {t('deleteVariable')}
          </button>
        </div>
      </header>

      <div className={styles.sections}>
        <EnvironmentVariableDefault
          variable={variable}
          inheritingCount={inheritingCount}
          isRevealed={isRevealed}
          onToggleReveal={() => setIsRevealed((revealed) => !revealed)}
          onSave={(value) =>
            variable.value !== null
              ? setPendingDefault(value)
              : void save({ value })
          }
        />

        <EnvironmentVariableServices
          variable={variable}
          services={services}
          isRevealed={isRevealed}
          onSaveOverride={(serviceId, value) =>
            withUndo(t('ownValue', { name: nameOf(serviceId) }), {
              overrides: { ...variable.overrides, [serviceId]: value },
            })
          }
          onResetOverride={(serviceId) =>
            withUndo(
              t('inheritsAgain', { name: nameOf(serviceId) }),
              {
                overrides: Object.fromEntries(
                  Object.entries(variable.overrides).filter(
                    ([id]) => id !== serviceId,
                  ),
                ),
              },
            )
          }
          onResetAll={() =>
            withUndo(t('allInherit'), {
              overrides: {},
            })
          }
          onAddServices={handleAddServices}
          onRemoveService={(serviceId) =>
            withUndo(t('noLonger', { name: nameOf(serviceId) }), {
              serviceIds: variable.serviceIds.filter(
                (current) => current !== serviceId,
              ),
              overrides: Object.fromEntries(
                Object.entries(variable.overrides).filter(
                  ([id]) => id !== serviceId,
                ),
              ),
            })
          }
        />
      </div>
    </div>
  );
}
