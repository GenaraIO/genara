import type { ProjectSpecification } from "@/types/project-specification.js";
import { AccessControlEntryProvider } from "./access-control-entry-provider.js";
import { DataTypeProvider } from "./datatype-provider.js";
import { EndpointProvider } from "./endpoint-provider.js";
import { EventProvider } from "./event-provider.js";
import { FieldProvider } from "./field-provider.js";
import { ProcessProvider } from "./process-provider.js";
import { ServiceProvider } from "./service-provider.js";
import { VariableProvider } from "./variable-provider.js";
import { WorkflowProvider } from "./workflow-provider.js";
import { WorkflowElementProvider } from "./workflow-element-provider.js";
import { WorkflowConnectorProvider } from "./workflow-connector-provider.js";

export class ProjectSpecificationAPI {
  project: ProjectSpecification;
  accessControlEntryProvider: AccessControlEntryProvider;
  dataTypeProvider: DataTypeProvider;
  endpointProvider: EndpointProvider;
  eventProvider: EventProvider;
  fieldProvider: FieldProvider;
  processProvider: ProcessProvider;
  serviceProvider: ServiceProvider;
  variableProvider: VariableProvider;
  workflowProvider: WorkflowProvider;
  workflowElementProvider: WorkflowElementProvider;
  workflowConnectorProvider: WorkflowConnectorProvider;

  constructor(project: ProjectSpecification) {
    this.project = project;

    // Layer 2: Simple providers with ProjectProvider dependency
    this.accessControlEntryProvider = new AccessControlEntryProvider(
      this.project,
    );
    this.fieldProvider = new FieldProvider(this.project);
    this.variableProvider = new VariableProvider(this.project);

    // Layer 3: Providers with multiple dependencies (handle circular deps)
    this.workflowProvider = new WorkflowProvider(this.project);
    // Initialize circular dependencies
    this.endpointProvider = new EndpointProvider(
      this.project,
      this.accessControlEntryProvider,
      this.workflowProvider,
    );
    this.workflowProvider.endpointProvider = this.endpointProvider;

    this.processProvider = new ProcessProvider(
      this.project,
      this.workflowProvider,
    );
    this.workflowProvider.processProvider = this.processProvider;

    this.workflowConnectorProvider = new WorkflowConnectorProvider(
      this.endpointProvider,
      this.processProvider,
      this.workflowProvider,
    );
    this.workflowElementProvider = new WorkflowElementProvider(
      this.endpointProvider,
      this.processProvider,
      this.workflowProvider,
      this.workflowConnectorProvider,
    );
    this.endpointProvider.workflowElementProvider =
      this.workflowElementProvider;
    this.processProvider.workflowElementProvider = this.workflowElementProvider;
    this.eventProvider = new EventProvider(
      this.project,
      this.endpointProvider,
      this.workflowProvider,
      this.processProvider,
      this.workflowElementProvider,
    );
    this.processProvider.eventProvider = this.eventProvider;

    this.dataTypeProvider = new DataTypeProvider(
      this.project,
      this.endpointProvider,
      this.processProvider,
      this.eventProvider,
    );
    this.endpointProvider.dataTypeProvider = this.dataTypeProvider;
    this.serviceProvider = new ServiceProvider(
      this.project,
      this.accessControlEntryProvider,
      this.workflowProvider,
      this.endpointProvider,
      this.eventProvider,
      this.processProvider,
    );
  }
}
