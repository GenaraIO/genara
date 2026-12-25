import type { ProjectSpecification } from "@/types/project-specification.js";
import { ConnectionProvider } from "./connection-provider.js";
import { DataTypeProvider } from "./datatype-provider.js";
import { EndpointProvider } from "./endpoint-provider.js";
import { EventProvider } from "./event-provider.js";
import { FieldProvider } from "./field-provider.js";
import { FlowProvider } from "./flow-provider.js";
import { FunctionProvider } from "./function-provider.js";
import { ServiceProvider } from "./service-provider.js";
import { VariableProvider } from "./variable-provider.js";

export class ProjectSpecificationAPI {
  project: ProjectSpecification;
  connectionProvider: ConnectionProvider;
  dataTypeProvider: DataTypeProvider;
  endpointProvider: EndpointProvider;
  eventProvider: EventProvider;
  fieldProvider: FieldProvider;
  flowProvider: FlowProvider;
  functionProvider: FunctionProvider;
  serviceProvider: ServiceProvider;
  variableProvider: VariableProvider;

  constructor(project: ProjectSpecification) {
    this.project = project;
    this.connectionProvider = new ConnectionProvider(this.project);
    this.flowProvider = new FlowProvider(this.project, this.connectionProvider);
    this.fieldProvider = new FieldProvider(this.project);
    this.variableProvider = new VariableProvider(this.project);
    this.endpointProvider = new EndpointProvider(this.project, this.connectionProvider);
    this.functionProvider = new FunctionProvider(this.project, this.connectionProvider);
    this.eventProvider = new EventProvider(this.project, this.endpointProvider, this.functionProvider, this.connectionProvider);
    this.functionProvider.eventProvider = this.eventProvider;
    this.dataTypeProvider = new DataTypeProvider(this.project, this.endpointProvider, this.functionProvider, this.eventProvider);
    this.endpointProvider.dataTypeProvider = this.dataTypeProvider;
    this.serviceProvider = new ServiceProvider(
      this.project,
      this.connectionProvider,
      this.endpointProvider,
      this.eventProvider,
      this.functionProvider,
    );
  }
}
