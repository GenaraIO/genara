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
import { WorkflowSchema } from "./workflow";
import { DatabaseSchema, ExternalToolSchema } from "./resource";
import { workflowIssues } from "./access";
import { processIssues, ProcessSchema } from "./process";
import { CronJobSchema } from "./cron-job";
import { AccessEntrySchema } from "./access-control";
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
      },
      z.core.$strip
    >
  >;
  workflows: z.ZodRecord<z.ZodString, typeof WorkflowSchema>;
  processes: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        name: z.ZodString;
        description: z.ZodString;
        serviceId: z.ZodString;
      },
      z.core.$strip
    >
  >;
  // Optional like `tables`; the WHEN of a schedule. Workflows draw it and its arrows say which processes it starts (10.0.0).
  cronJobs: z.ZodOptional<z.ZodRecord<z.ZodString, typeof CronJobSchema>>;
  accessControlAllowList: z.ZodRecord<
    z.ZodString,
    z.ZodObject<
      {
        id: z.ZodOptional<z.ZodString>;
        projectId: z.ZodOptional<z.ZodString>;
        createdAt: TimestampType;
        updatedAt: TimestampType;
        endpointId: z.ZodString;
        actorType: z.ZodEnum<{
          SERVICE: "SERVICE";
          NAMED_ACTOR: "NAMED_ACTOR";
          ROLE: "ROLE";
          AUTHENTICATED: "AUTHENTICATED";
        }>;
        actorRef: z.ZodString;
        serviceId: z.ZodOptional<z.ZodString>;
        description: z.ZodOptional<z.ZodString>;
        allowed: z.ZodBoolean;
      },
      z.core.$strip
    >
  >;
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
    workflows: z.record(idType, WorkflowSchema),
    processes: z.record(idType, ProcessSchema),
    cronJobs: z.record(idType, CronJobSchema).optional(),
    // Since 9.5.0 derived from the workflow arrows (effectiveAccess), not edited on its own.
    accessControlAllowList: z.record(idType, AccessEntrySchema),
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
    for (const [path, message] of processIssues(spec)) {
      ctx.addIssue({ code: "custom", path: ["processes", ...path], message });
    }
    for (const [path, message] of workflowIssues(spec)) {
      ctx.addIssue({ code: "custom", path: ["workflows", ...path], message });
    }
    for (const [path, message] of variableIssues(spec)) {
      ctx.addIssue({ code: "custom", path, message });
    }
  });

export type ProjectSpecification = z.infer<typeof ProjectSpecificationSchema>;
