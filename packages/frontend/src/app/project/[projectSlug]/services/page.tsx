"use client";

import { use, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import styles from "./page.module.scss";
import {
  useServices,
  useServiceSelection,
  useBulkDuplicate,
  useServiceRows,
  filterServiceRows,
  sortServiceRows,
  EMPTY_FILTERS,
  ServiceModal,
  ServiceSelectionBar,
  ServiceBulkDeleteDialog,
  ServiceList,
  type ServiceListFilters,
  type ServiceResponse,
  type ServiceSort,
} from "@/features/service";
import { DeleteServiceDialog } from "@/features/service-detail";
import { useProjectAddress, useProjectId } from "@/features/project";
import { useAppRouter } from "@/utils/routes";
import { PageHeader } from "@/components/layout";
import { toast } from "@/store/toastStore";
import { errorText, useT } from "@/i18n";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

export default function ServicesPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const router = useAppRouter();
  const t = useT("pages");
  const tCommon = useT("common");

  const projectId = useProjectId();
  // From the same two cached lookups the layout did: either half of the URL can be an alias.
  const { ref } = useProjectAddress(projectSlug);
  const { data: services = [], isLoading, isError } = useServices(projectId);
  const { rows, frameworks, databases } = useServiceRows(projectId, services);
  const { duplicateAll, isDuplicating } = useBulkDuplicate(projectId);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceResponse | null>(null);
  const [deletingService, setDeletingService] = useState<ServiceResponse | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState<ServiceResponse[] | null>(null);
  const [filters, setFilters] = useState<ServiceListFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<ServiceSort>("updated");

  const serviceIds = useMemo(() => services.map((service) => service.id), [services]);
  const selection = useServiceSelection({
    serviceIds,
    shortcuts: !isCreateModalOpen && !editingService && !deletingService && !bulkDeleting,
  });
  const selectedServices = services.filter((service) => selection.selectedIds.includes(service.id));

  const visible = useMemo(() => sortServiceRows(filterServiceRows(rows, filters), sort), [rows, filters, sort]);

  const copyId = async (service: ServiceResponse) => {
    try {
      await navigator.clipboard.writeText(service.id);
      toast.success(t("services.idCopied"));
    } catch {
      toast.error(errorText("ERR_CLIENT_COPY_FAILED"));
    }
  };

  const allVisibleSelected = visible.every((row) => selection.isChecked(row.service.id));
  const selectVisible = () =>
    selection.replace([...selection.selectedIds, ...visible.map((row) => row.service.id)]);
  const toggleVisible = (allChecked: boolean) => {
    if (!allChecked) return selectVisible();
    const shown = new Set(visible.map((row) => row.service.id));
    selection.replace(selection.selectedIds.filter((id) => !shown.has(id)));
  };

  return (
    <div className={styles.container}>
      {isCreateModalOpen && <ServiceModal projectId={projectId} onClose={() => setIsCreateModalOpen(false)} />}
      {editingService && (
        <ServiceModal projectId={projectId} service={editingService} onClose={() => setEditingService(null)} />
      )}
      {bulkDeleting && (
        <ServiceBulkDeleteDialog
          projectId={projectId}
          services={bulkDeleting}
          onClose={(refusedIds) => {
            setBulkDeleting(null);
            selection.replace(refusedIds);
          }}
        />
      )}
      {deletingService && (
        <DeleteServiceDialog
          projectId={projectId}
          projectRef={ref}
          service={deletingService}
          onClose={() => setDeletingService(null)}
        />
      )}
      <PageHeader
        title={t("services.title")}
        count={isLoading ? undefined : services.length}
        subtitle={t("services.subtitle")}
        actions={
          <button onClick={() => setIsCreateModalOpen(true)} className="cta-button medium-button">
            <Plus size={16} />
            {t("services.create")}
          </button>
        }
      />

      <ServiceList>
        {services.length > 0 && (
          <ServiceList.Toolbar
            filters={filters}
            onFiltersChange={setFilters}
            sort={sort}
            onSortChange={setSort}
            frameworks={frameworks}
            databases={databases}
            resultCount={visible.length}
            canSelect
            isSelecting={selection.isSelecting}
            onSelectToggle={selection.isSelecting ? selection.stop : selection.start}
          />
        )}

        {isLoading && <p className={styles.stateText}>{tCommon("loading")}</p>}
        {isError && <p className={styles.errorText}>{errorText("ERR_CLIENT_SERVICES_LOAD_FAILED")}</p>}

        {!isLoading && !isError && services.length === 0 && (
          <ServiceList.Empty kind="empty" onCreate={() => setIsCreateModalOpen(true)} />
        )}
        {services.length > 0 && visible.length === 0 && (
          <ServiceList.Empty kind="noMatch" onClear={() => setFilters(EMPTY_FILTERS)} />
        )}

        {visible.length > 0 && (
          <ServiceList.Table
            rows={visible}
            isSelecting={selection.isSelecting}
            isChecked={selection.isChecked}
            onToggle={selection.toggle}
            onToggleAll={toggleVisible}
            onOpen={(service) => router.toProjectService(ref, service.name)}
            onEdit={setEditingService}
            onDuplicate={(service) => duplicateAll([service])}
            onCopyId={copyId}
            onDelete={setDeletingService}
            isDuplicating={isDuplicating}
          />
        )}
      </ServiceList>

      {selection.isSelecting && (
        <ServiceSelectionBar
          count={selectedServices.length}
          selectAllCount={allVisibleSelected ? undefined : visible.length}
          isBusy={isDuplicating}
          onSelectAll={selectVisible}
          onDeselectAll={() => selection.replace([])}
          onDuplicate={() => duplicateAll(selectedServices)}
          onDelete={() => setBulkDeleting(selectedServices)}
          onDone={selection.stop}
        />
      )}
    </div>
  );
}
