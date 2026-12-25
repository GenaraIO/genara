"use client";

import type { ElementTypeName } from "@core/schemas/flow";
import ActorModal from "@/features/actor/components/ActorModal";
import { DatabaseWizard } from "@/features/database";
import { EndpointModal } from "@/features/endpoint";
import { EventModal } from "@/features/event";
import { ToolModal } from "@/features/external-tool";
import { CronJobModal, FunctionModal } from "@/features/function";

export type NewElement = { type: ElementTypeName; id: string; serviceId?: string };

type Props = {
  projectId: string;
  type: ElementTypeName;
  /** The element is saved, and the lists of the project show it. */
  onCreated: (element: NewElement) => void;
  onClose: () => void;
};

/** The dialog that creates an element of this kind, wherever one is missing. */
export default function NewElementDialog({ projectId, type, onCreated, onClose }: Props) {
  const created = ({ id, serviceId }: { id: string; serviceId?: string }) => onCreated({ type, id, ...(serviceId ? { serviceId } : {}) });
  const props = { projectId, onCreated: created, onClose };
  switch (type) {
    case "endpoint":
      return <EndpointModal {...props} />;
    case "function":
      return <FunctionModal {...props} />;
    case "event":
      return <EventModal {...props} />;
    case "cronJob":
      return <CronJobModal {...props} />;
    case "externalTool":
      return <ToolModal {...props} />;
    case "actor":
      return <ActorModal {...props} />;
    case "database":
      return (
        <DatabaseWizard
          projectId={projectId}
          onClose={onClose}
          onCreated={(database) => {
            created({ id: database.id });
            onClose();
          }}
        />
      );
  }
}
