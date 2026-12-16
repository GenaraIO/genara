export { ProjectSpecificationAPI } from "@/provider/project-specification-api.js";

// Type-only export of the 13 provider classes (F-LIB-..., see
// open-libraries-project-specification-ts-src-provider-index-ts.md, option B).
// They appear as public field types of ProjectSpecificationAPI (project-specification-api.ts:18-30).
// Without these lines a consumer could not name the type.
// Deliberately `export type`, not `export`: constructors and method surfaces are NOT promised, only the types for annotations.
// This is the smallest cut (see Q9 decision 2026-08-11: breaking changes allowed, but nothing here is breaking anyway).
export type { AccessControlEntryProvider } from "./access-control-entry-provider.js";
export type { DataTypeProvider } from "./datatype-provider.js";
export type { EndpointProvider } from "./endpoint-provider.js";
export type { EventProvider } from "./event-provider.js";
export type { FieldProvider } from "./field-provider.js";
export type { ProcessProvider } from "./process-provider.js";
export type { ServiceProvider } from "./service-provider.js";
export type { VariableProvider } from "./variable-provider.js";
export type { WorkflowProvider } from "./workflow-provider.js";
export type { WorkflowElementProvider } from "./workflow-element-provider.js";
export type { WorkflowConnectorProvider } from "./workflow-connector-provider.js";
