'use client';

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { useProject, useProjectId } from '@/features/project';
import { useServices } from '@/features/service';
import {
  buildImportPlan,
  EnvFileInput,
  EnvImportReview,
  EnvImportTargets,
  parseEnvFile,
  useEnvironmentVariables,
  useEnvironmentVariableMutations,
  type ImportConflictMode,
} from '@/features/environment-variable';
import { toast } from '@/store/toastStore';
import { apiErrorMessage } from '@/utils/apiError';
import { ROUTES, useAppRouter } from '@/utils/routes';
import { useProjectAddress } from '@/features/project';
import { useT } from '@/i18n';
import styles from './page.module.scss';

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

export default function EnvironmentVariablesImportPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const t = useT('variables');
  const tCommon = useT('common');
  const { ref } = useProjectAddress(projectSlug);
  const projectId = useProjectId();
  const router = useAppRouter();

  const { data: project } = useProject(projectId);
  const { data: services = [] } = useServices(projectId);
  const { data: variables = [] } = useEnvironmentVariables(projectId);
  const { importMany } = useEnvironmentVariableMutations(projectId);

  const [fileContent, setFileContent] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [skippedKeys, setSkippedKeys] = useState<string[]>([]);
  const [overriddenMaskedKeys, setOverriddenMaskedKeys] = useState<string[]>(
    [],
  );
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[] | null>(
    null,
  );
  const [conflictMode, setConflictMode] = useState<ImportConflictMode>('keep');

  const entries = useMemo(() => parseEnvFile(fileContent), [fileContent]);

  const serviceIds =
    selectedServiceIds ?? services.map((service) => service.id);

  const maskedKeys = entries
    .filter(
      (entry) =>
        entry.masked !== overriddenMaskedKeys.includes(entry.key),
    )
    .map((entry) => entry.key);

  const plan = buildImportPlan({
    entries,
    existing: variables,
    targetServiceIds: serviceIds,
    skippedKeys,
    maskedKeys,
    conflictMode,
  });

  const toggleIn = (list: string[], key: string) =>
    list.includes(key) ? list.filter((entry) => entry !== key) : [...list, key];

  const handleImport = async () => {
    const rows = [...plan.created, ...plan.changed].filter(
      (row) => !row.isSkipped,
    );

    const targets = rows.map((row) => {
      const current = variables.find((variable) => variable.key === row.key);
      const keptOverrides = !current
        ? {}
        : conflictMode === 'keep'
          ? current.overrides
          : Object.fromEntries(
              Object.entries(current.overrides).filter(
                ([serviceId]) => !serviceIds.includes(serviceId),
              ),
            );

      return {
        key: row.key,
        value: row.value,
        kind: row.kind,
        masked: row.masked,
        serviceIds: [
          ...new Set([...(current?.serviceIds ?? []), ...serviceIds]),
        ],
        overrides: keptOverrides,
        appliesToFutureServices: current?.appliesToFutureServices ?? true,
      };
    });

    try {
      await importMany.mutateAsync({ variables: targets });
    } catch (e) {
      toast.error(apiErrorMessage(e, 'ERR_CLIENT_ENV_VAR_IMPORT_FAILED'));
      return;
    }

    toast.success(
      t('imported', {
        variables: t('variables', { count: rows.length }),
        services: t('services', { count: serviceIds.length }),
      }),
    );
    router.toProjectEnvironmentVariables(ref);
  };

  return (
    <div className={styles.container}>
      <nav className={styles.breadcrumb}>
        <Link href={ROUTES.projectEnvironmentVariables(ref)}>
          {t('title')}
        </Link>
        <span className={styles.breadcrumbSeparator}>/</span>
        <span className={styles.breadcrumbCurrent}>{t('import')}</span>
      </nav>

      <header className={styles.header}>
        <h1 className={styles.title}>{t('importTitle')}</h1>
        {project?.name && <p className={styles.subtitle}>{project.name}</p>}
      </header>

      <div className={styles.columns}>
        <EnvFileInput
          value={fileContent}
          onChange={setFileContent}
          onFileLoaded={setFileName}
        />
        <EnvImportTargets
          services={services}
          variables={variables}
          selectedIds={serviceIds}
          onChange={setSelectedServiceIds}
        />
      </div>

      {entries.length > 0 && (
        <div className={styles.plan}>
          <EnvImportReview
            plan={plan}
            sourceLabel={fileName ?? t('pasted')}
            lineCount={entries.length}
            targetServices={services.filter((service) =>
              serviceIds.includes(service.id),
            )}
            services={services}
            maskedKeys={maskedKeys}
            conflictMode={conflictMode}
            onToggleSkip={(key) =>
              setSkippedKeys((previous) => toggleIn(previous, key))
            }
            onToggleMasked={(key) =>
              setOverriddenMaskedKeys((previous) => toggleIn(previous, key))
            }
            onConflictModeChange={setConflictMode}
          />
        </div>
      )}

      <footer className={styles.footer}>
        <p className={styles.summary}>
          {t('summary', {
            created: plan.created.filter((row) => !row.isSkipped).length,
            changed: plan.changed.filter((row) => !row.isSkipped).length,
            identical: plan.identical.length,
          })}
        </p>
        <div className={styles.footerActions}>
          <Link
            href={ROUTES.projectEnvironmentVariables(ref)}
            className="secondary-button medium-button"
          >
            {tCommon('action.cancel')}
          </Link>
          <button
            className="cta-button medium-button"
            disabled={
              plan.importedCount === 0 ||
              serviceIds.length === 0 ||
              importMany.isPending
            }
            onClick={handleImport}
          >
            {t('importButton', { variables: t('variables', { count: plan.importedCount }) })}
          </button>
        </div>
      </footer>
    </div>
  );
}
