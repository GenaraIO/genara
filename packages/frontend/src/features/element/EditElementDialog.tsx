"use client";

import type { ElementTypeName } from "@core/schemas/flow";
import ActorModal from "@/features/actor/components/ActorModal";
import { useActors } from "@/features/actor/hooks";
import { DatabaseModal, useResources } from "@/features/database";
import { EndpointModal, useServiceEndpoints } from "@/features/endpoint";
import { EventModal, useEvents } from "@/features/event";
import { ToolModal, useExternalTools } from "@/features/external-tool";
import { CronJobModal, FunctionModal, useCronJobs, useProjectFunctions } from "@/features/function";
import { ServiceModal, useServices } from "@/features/service";
import { useWorkloads, WorkloadModal } from "@/features/workload";

/** What the pictures of the project show and somebody can change. An endpoint is found by its service. */
export type EditTarget = { type: ElementTypeName | "service" | "workload"; id: string; serviceId?: string };

type Props = { projectId: string; target: EditTarget; onClose: () => void };

const find = <T extends { id: string }>(list: T[] | undefined, id: string): T | undefined => list?.find((entry) => entry.id === id);

const EDITORS: Record<EditTarget["type"], (props: Props) => React.ReactNode> = {
  endpoint: function EditEndpoint({ projectId, target, onClose }) {
    const endpoint = find(useServiceEndpoints(projectId, target.serviceId ?? "").data, target.id);
    return endpoint && <EndpointModal projectId={projectId} endpoint={endpoint} onClose={onClose} />;
  },
  function: function EditFunction({ projectId, target, onClose }) {
    const fn = find(useProjectFunctions(projectId).data, target.id);
    return fn && <FunctionModal projectId={projectId} fn={fn} onClose={onClose} />;
  },
  event: function EditEvent({ projectId, target, onClose }) {
    const event = find(useEvents(projectId).data, target.id);
    return event && <EventModal projectId={projectId} event={event} onClose={onClose} />;
  },
  cronJob: function EditCronJob({ projectId, target, onClose }) {
    const cronJob = find(useCronJobs(projectId).data, target.id);
    return cronJob && <CronJobModal projectId={projectId} cronJob={cronJob} onClose={onClose} />;
  },
  actor: function EditActor({ projectId, target, onClose }) {
    const actor = find(useActors(projectId).data, target.id);
    return actor && <ActorModal projectId={projectId} actor={actor} onClose={onClose} />;
  },
  externalTool: function EditTool({ projectId, target, onClose }) {
    const tool = find(useExternalTools(projectId).data, target.id);
    return tool && <ToolModal projectId={projectId} tool={tool} onClose={onClose} />;
  },
  database: function EditDatabase({ projectId, target, onClose }) {
    const database = find(useResources(projectId, "databases").data, target.id);
    return database && <DatabaseModal projectId={projectId} database={database} onClose={onClose} />;
  },
  service: function EditService({ projectId, target, onClose }) {
    const service = find(useServices(projectId).data, target.id);
    return service && <ServiceModal projectId={projectId} service={service} onClose={onClose} />;
  },
  workload: function EditWorkload({ projectId, target, onClose }) {
    const { data: workloads = [] } = useWorkloads(projectId);
    const workload = find(workloads, target.id);
    return workload && <WorkloadModal projectId={projectId} workload={workload} workloads={workloads} onClose={onClose} />;
  },
};

/** The dialog that changes an element, opened from wherever it is shown. */
export default function EditElementDialog(props: Props) {
  const Editor = EDITORS[props.target.type];
  return <Editor {...props} />;
}
