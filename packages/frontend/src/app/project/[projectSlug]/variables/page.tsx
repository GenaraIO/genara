'use client';

import { use, useMemo, useState } from 'react';
import { Plus, Search, Upload } from 'lucide-react';
import { PageHeader } from '@/components/layout';
import { Tabs, Textbox } from '@/components/ui';
import { useProject, useProjectId } from '@/features/project';
import { useServices } from '@/features/service';
import {
  EnvironmentVariableModal,
  EnvironmentVariablesEmptyState,
  EnvironmentVariablesTable,
  DeleteVariableDialog,
  useEnvironmentVariables,
  useEnvironmentVariableMutations,
  type EnvironmentVariable,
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

type KeyFilter = 'all' | 'missing';

const nextCopyKey = (key: string, variables: EnvironmentVariable[]) => {
  const taken = new Set(variables.map((variable) => variable.key));
  let candidate = `${key}_COPY`;
  for (let count = 2; taken.has(candidate); count++)
    candidate = `${key}_COPY_${count}`;
  return candidate;
};

export default function EnvironmentVariablesPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const t = useT('variables');
  const { ref } = useProjectAddress(projectSlug);
  const projectId = useProjectId();
  const router = useAppRouter();

  const { data: project } = useProject(projectId);
  const { data: services = [] } = useServices(projectId);
  const { data: variables = [], isPending } =
    useEnvironmentVariables(projectId);
  const { create, update } = useEnvironmentVariableMutations(projectId);

  const [modal, setModal] = useState<{
    variable?: EnvironmentVariable;
  } | null>(null);
  const [pendingDelete, setPendingDelete] =
    useState<EnvironmentVariable | null>(null);
  const [keyFilter, setKeyFilter] = useState<KeyFilter>('all');
  const [search, setSearch] = useState('');

  const missingCount = useMemo(
    () =>
      variables.filter(
        (variable) => variable.serviceIds.length < services.length,
      ).length,
    [variables, services.length],
  );

  const filtered = variables.filter((variable) => {
    const matchesFilter =
      keyFilter === 'all' || variable.serviceIds.length < services.length;
    return (
      matchesFilter && variable.key.toLowerCase().includes(search.toLowerCase())
    );
  });

  const openImport = () =>
    router.toProjectEnvironmentVariablesImport(ref);

  const draftOf = (variable: EnvironmentVariable) => ({
    key: variable.key,
    value: variable.value,
    kind: variable.kind,
    masked: variable.masked,
    appliesToFutureServices: variable.appliesToFutureServices,
    serviceIds: variable.serviceIds,
    overrides: variable.overrides,
  });

  const duplicate = async (variable: EnvironmentVariable) => {
    const copyKey = nextCopyKey(variable.key, variables);
    try {
      await create.mutateAsync({ ...draftOf(variable), key: copyKey });
      toast.success(t('created', { key: copyKey }));
    } catch (e) {
      toast.error(apiErrorMessage(e, 'ERR_CLIENT_ENV_VAR_SAVE_FAILED'));
    }
  };

  const projectName = project?.name ?? '';

  return (
    <div className={styles.container}>
      {modal && (
        <EnvironmentVariableModal
          projectId={projectId}
          draftKey={`env:${projectId}:${modal.variable?.id ?? "new"}`}
          projectName={projectName}
          services={services}
          variables={variables}
          variable={modal.variable}
          onClose={() => setModal(null)}
          onSave={async (draft, id) => {
            if (id) await update.mutateAsync({ id, data: draft });
            else await create.mutateAsync(draft);
          }}
        />
      )}

      {pendingDelete && (
        <DeleteVariableDialog
          projectId={projectId}
          variable={pendingDelete}
          serviceNameOf={(serviceId) => services.find((service) => service.id === serviceId)?.name ?? t('thisService')}
          onClose={() => setPendingDelete(null)}
        />
      )}

      <PageHeader
        title={t('title')}
        subtitle={
          <>
            {projectName ? `${projectName} · ` : ''}
            {t('keys', { count: variables.length })} ·{' '}
            {t('services', { count: services.length })}
            {missingCount > 0 && (
              <>
                {' · '}
                <button
                  className={styles.subtitleLink}
                  onClick={() => setKeyFilter('missing')}
                >
                  {t('missingSomewhere', { count: missingCount })}
                </button>
              </>
            )}
          </>
        }
        actions={
          variables.length > 0 ? (
            <>
              <button
                className="secondary-button medium-button"
                onClick={openImport}
              >
                <Upload size={15} />
                {t('importEnv')}
              </button>
              <button
                className="cta-button medium-button"
                onClick={() => setModal({})}
              >
                <Plus size={16} />
                {t('add')}
              </button>
            </>
          ) : undefined
        }
      />

      {variables.length === 0 ? (
        isPending ? null : (
          <EnvironmentVariablesEmptyState
            serviceCount={services.length}
            onAddVariable={() => setModal({})}
            onImportEnv={openImport}
          />
        )
      ) : (
        <>
          <div className={styles.filtersSection}>
            <Tabs value={keyFilter} onValueChange={(value) => setKeyFilter(value as 'all' | 'missing')}>
              <Tabs.List label={t('keyFilter')}>
                <Tabs.Tab value="all">{t('allKeys', { count: variables.length })}</Tabs.Tab>
                {missingCount > 0 && (
                  <Tabs.Tab value="missing">
                    {t('missing')}
                    <Tabs.Count>{missingCount}</Tabs.Count>
                  </Tabs.Tab>
                )}
              </Tabs.List>
            </Tabs>

            <Textbox.InputWrapper className={styles.searchWrapper}>
              <Search size={16} className={styles.searchIcon} />
              <Textbox.Input
                type="text"
                placeholder={t('filterKeys')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </Textbox.InputWrapper>
          </div>

          <EnvironmentVariablesTable
            variables={filtered}
            services={services}
            hrefFor={(variable) =>
              ROUTES.projectEnvironmentVariable(ref, variable.key)
            }
            onRename={(variable) => setModal({ variable })}
            onDuplicate={duplicate}
            onDelete={setPendingDelete}
          />
        </>
      )}
    </div>
  );
}
