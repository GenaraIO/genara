import { z } from "zod";
import { VariableSchema, variableIssues } from "./variable";
import { DataTypeSchema } from "./datatype";
import { DerivationSchema } from "./derivation";
import { FieldSchema } from "./field";
import {
  EnumSchema,
  EnumValuesSchema,
  collectEnumFieldIssues,
  collectEnumIssues,
} from "./enum";
import { RuleSetSchema } from "./rule-set";
import type { FieldConstraints } from "./field-constraints";
import { ServiceSchema } from "./service";
import { EventSchema } from "./event";
import { EndpointSchema, Method } from "./endpoint";
import { PluginReferenceSchema } from "./plugin-reference";
import { relationIssues, RelationSchema } from "./relation";
import { tableIssues, TableSchema } from "./table";
import { collectionIssues, CollectionSchema } from "./collection";
import { DatabaseSchema, ExternalToolSchema } from "./resource";
import { connectionIssues } from "./access";
import { functionIssues, FunctionSchema } from "./function";
import { CronJobSchema } from "./cron-job";
import { ActorSchema } from "./actor";
import { ConnectionSchema } from "./connection";
import { FlowSchema } from "./flow";
import { WorkloadSchema, workloadIssues } from "./workload";
import {
  idPattern,
  namePattern,
  SAFE_SLUG_CHARS,
} from "./helpers/regex-validation-patterns";
import { EndpointResponseAssociation } from "./endpoint-response-association";
import { VariableServiceAssociationValue } from "./variable-service-association-value";
import {
  projectDescriptionType,
  idType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export const ProjectSpecificationSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  slug: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  variables: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        value: z.ZodDefault<z.ZodString>;
        kind: z.ZodDefault<
          z.ZodEnum<{ plaintext: "plaintext"; secret: "secret"; file: "file" }>
        >;
        fileName: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >
  >;
  dataTypes: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        isPredefined: z.ZodDefault<z.ZodBoolean>;
        declarationStyle: z.ZodOptional<z.ZodString>;
        declarationStylePlugin: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >
  >;
  derivations: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        dataTypeId: z.ZodString;
        baseDataTypeId: z.ZodString;
        position: z.ZodOptional<z.ZodNumber>;
      },
      z.core.$strip
    >
  >;
  fields: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        parentDataTypeId: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        isRequired: z.ZodBoolean;
        isNullable: z.ZodOptional<z.ZodBoolean>;
        dataTypeId: z.ZodString;
        isArray: z.ZodOptional<z.ZodBoolean>;
        constraints: z.ZodOptional<z.ZodType<FieldConstraints>>;
        enumId: z.ZodOptional<z.ZodString>;
        enumValues: z.ZodOptional<typeof EnumValuesSchema>;
        inheritedFrom: z.ZodOptional<z.ZodString>;
        ruleSetId: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >
  >;
  services: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        baseUrl: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >
  >;
  events: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        payloadDataTypeId: z.ZodString;
      },
      z.core.$strip
    >
  >;
  endpoints: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        method: z.ZodEnum<typeof Method>;
        path: z.ZodString;
        serviceId: z.ZodString;
        queryParamDatatypeId: z.ZodOptional<z.ZodString>;
        pathParamDatatypeId: z.ZodOptional<z.ZodString>;
        bodyDatatypeId: z.ZodOptional<z.ZodString>;
        headerDatatypeId: z.ZodOptional<z.ZodString>;
        formDatatypeId: z.ZodOptional<z.ZodString>;
        denyAll: z.ZodOptional<z.ZodBoolean>;
      },
      z.core.$strip
    >
  >;
  // 13.0.0: functions (were processes), the graph of connections, flows (were workflows) as views on it, actors and workloads.
  functions: z.ZodRecord<z.ZodString, typeof FunctionSchema>;
  connections: z.ZodRecord<z.ZodString, typeof ConnectionSchema>;
  flows: z.ZodRecord<z.ZodString, typeof FlowSchema>;
  // Optional like `tables`; readers take `?? {}`.
  actors: z.ZodOptional<z.ZodRecord<z.ZodString, typeof ActorSchema>>;
  workloads: z.ZodOptional<z.ZodRecord<z.ZodString, typeof WorkloadSchema>>;
  // Optional like `tables`; the WHEN of a schedule. Its connections say which functions it starts (10.0.0).
  cronJobs: z.ZodOptional<z.ZodRecord<z.ZodString, typeof CronJobSchema>>;
  variableServiceAssociations: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        serviceId: z.ZodString;
        variableId: z.ZodString;
        overrideValue: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >
  >;
  endpointResponseDataTypeAssociations: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        httpStatusCode: z.ZodInt;
        endpointId: z.ZodString;
        dataTypeId: z.ZodOptional<z.ZodString>;
        isArray: z.ZodOptional<z.ZodBoolean>;
      },
      z.core.$strip
    >
  >;
  // The installed catalog plugins, by reference: id + pinned version + parameters.
  //
  // OPTIONAL, not `.default([])`, and the difference is not cosmetic: ProjectSpecification is
  // z.infer, the OUTPUT type, where a defaulted field is REQUIRED — 9.1.0 shipped it defaulted
  // and broke every literal that builds a whole specification in TypeScript, while parsing
  // stayed compatible. Optional keeps both halves additive. Readers take `?? []`.
  // Optional for the same reason as `plugins` below; readers take `?? {}` (project-specification-ts#15).
  relations: z.ZodOptional<z.ZodRecord<z.ZodString, typeof RelationSchema>>;
  // Optional like `relations`; readers take `?? {}`.
  tables: z.ZodOptional<z.ZodRecord<z.ZodString, typeof TableSchema>>;
  // Optional like `tables`; the collections of MongoDB databases (9.6.0).
  collections: z.ZodOptional<z.ZodRecord<z.ZodString, typeof CollectionSchema>>;
  databases: z.ZodOptional<z.ZodRecord<z.ZodString, typeof DatabaseSchema>>;
  externalTools: z.ZodOptional<
    z.ZodRecord<z.ZodString, typeof ExternalToolSchema>
  >;
  enums: z.ZodOptional<z.ZodRecord<z.ZodString, typeof EnumSchema>>;
  // 9.23.0: named field rule sets; readers take `?? {}`.
  ruleSets: z.ZodOptional<z.ZodRecord<z.ZodString, typeof RuleSetSchema>>;
  plugins: z.ZodOptional<
    z.ZodArray<
      z.ZodObject<
        {
          id: z.ZodString;
          version: z.ZodString;
          enabled: z.ZodBoolean;
          configuration: z.ZodRecord<z.ZodString, z.ZodUnknown>;
          serviceIds: z.ZodArray<z.ZodString>;
          serviceConfiguration: z.ZodOptional<
            z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodUnknown>>
          >;
          databaseIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
          refinements: z.ZodOptional<
            z.ZodArray<
              z.ZodObject<
                { fieldId: z.ZodString; type: z.ZodString },
                z.core.$strip
              >
            >
          >;
          cronJobIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
          toolIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
        },
        z.core.$strip
      >
    >
  >;
}> = z
  .object({
    id: z.string().regex(idPattern, "Invalid ID format").optional(),
    createdAt: timestampType,
    updatedAt: timestampType,
    name: z
      .string()
      .min(1, "Name is required")
      .max(100, "Name must be less than 100 characters")
      .trim()
      .regex(namePattern, "Name contains invalid characters"),
    slug: z
      .string()
      .max(150, "Slug must be less than 150 characters")
      .min(1, "Slug is required")
      .trim()
      .regex(
        SAFE_SLUG_CHARS,
        "Slug must be lowercase words separated by hyphens",
      ),
    description: projectDescriptionType,
    variables: z.record(idType, VariableSchema),
    dataTypes: z.record(idType, DataTypeSchema),
    derivations: z.record(idType, DerivationSchema),
    fields: z.record(idType, FieldSchema),
    services: z.record(idType, ServiceSchema),
    events: z.record(idType, EventSchema),
    endpoints: z.record(idType, EndpointSchema),
    functions: z.record(idType, FunctionSchema),
    // Keyed by the id connectionIdOf derives from the two ends; connectionIssues checks it.
    connections: z.record(idType, ConnectionSchema),
    flows: z.record(idType, FlowSchema),
    actors: z.record(idType, ActorSchema).optional(),
    workloads: z.record(idType, WorkloadSchema).optional(),
    cronJobs: z.record(idType, CronJobSchema).optional(),
    variableServiceAssociations: z.record(
      idType,
      VariableServiceAssociationValue,
    ),
    endpointResponseDataTypeAssociations: z.record(
      idType,
      EndpointResponseAssociation,
    ),
    relations: z.record(idType, RelationSchema).optional(),
    tables: z.record(idType, TableSchema).optional(),
    collections: z.record(idType, CollectionSchema).optional(),
    databases: z.record(idType, DatabaseSchema).optional(),
    externalTools: z.record(idType, ExternalToolSchema).optional(),
    enums: z.record(idType, EnumSchema).optional(),
    ruleSets: z.record(idType, RuleSetSchema).optional(),
    plugins: z.array(PluginReferenceSchema).optional(),
  })
  .superRefine((spec, ctx) => {
    for (const [id, definition] of Object.entries(spec.enums ?? {})) {
      for (const [path, message] of collectEnumIssues(id, definition, spec)) {
        ctx.addIssue({ code: "custom", path: ["enums", id, ...path], message });
      }
    }
    for (const [id, field] of Object.entries(spec.fields)) {
      for (const [path, message] of collectEnumFieldIssues(field, spec)) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", id, ...path],
          message,
        });
      }
    }
    for (const [id, relation] of Object.entries(spec.relations ?? {})) {
      for (const [path, message] of relationIssues(relation, spec)) {
        ctx.addIssue({
          code: "custom",
          path: ["relations", id, ...path],
          message,
        });
      }
    }
    for (const [id, table] of Object.entries(spec.tables ?? {})) {
      for (const [path, message] of tableIssues(id, table, spec)) {
        ctx.addIssue({
          code: "custom",
          path: ["tables", id, ...path],
          message,
        });
      }
    }
    for (const [id, collection] of Object.entries(spec.collections ?? {})) {
      for (const [path, message] of collectionIssues(id, collection, spec)) {
        ctx.addIssue({
          code: "custom",
          path: ["collections", id, ...path],
          message,
        });
      }
    }
    for (const [path, message] of functionIssues(spec)) {
      ctx.addIssue({ code: "custom", path: ["functions", ...path], message });
    }
    for (const [path, message] of workloadIssues(spec)) {
      ctx.addIssue({ code: "custom", path: ["workloads", ...path], message });
    }
    for (const [path, message] of connectionIssues(spec)) {
      ctx.addIssue({ code: "custom", path, message });
    }
    for (const [path, message] of variableIssues(spec)) {
      ctx.addIssue({ code: "custom", path, message });
    }
  });

export type ProjectSpecification = z.infer<typeof ProjectSpecificationSchema>;
