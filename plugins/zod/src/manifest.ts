import { defineManifest } from "@genara-io/plugin-sdk";
import { RECOGNIZES } from "./recognizes";
import { IMPORTS, SELECTOR, SHAPE, STYLE, ZOD_CONSTRAINTS, ZOD_TYPES, type SpecTypeId } from "./types";

/** One entry per spec type, under this plugin's selector. */
type ZodTypeMappings = Record<SpecTypeId, Record<typeof SELECTOR, { type: string }>>;

// The cast is the honest one: `Object.fromEntries` returns an index signature and cannot know
// that the keys are exactly SpecTypeId, which is what the committed plugin.json is compared to.
const typeMappings = Object.fromEntries(
  Object.entries(ZOD_TYPES).map(([id, type]) => [id, { [SELECTOR]: { type } }]),
) as unknown as ZodTypeMappings;

const constraintMappings = Object.fromEntries(
  Object.entries(ZOD_CONSTRAINTS).map(([key, mapping]) => [key, { [SELECTOR]: mapping }]),
);

/** plugin.json is written from this (`bun run manifest`); tests/manifest.test.ts keeps the two equal. */
export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: "genara/zod",
  version: "1.31.0",
  displayName: "Zod",
  icon: "assets/icon.png",
  iconDark: "assets/icon-dark.png",
  description:
    "Generates each data type as a zod schema plus its inferred type, instead of a class with decorators.",
  vendor: "Genara",
  category: "validation",
  docsUrl: "https://zod.dev/",
  // Checked against the host's SPEC_VERSION (the schema version), not the installed package major.
  engines: { genara: "^2.7.0", spec: "^14.0.0" },
  main: "src/apply.ts",
  ownedPaths: ["services/*/package.json"],
  dependencies: { "genara/nestjs": ">=0.7.0 <0.25.0" },
  extends: {},
  compatibleWith: { "genara/class-validator": "^1.0.0" },
  conflictsWith: [],
  target: "project",
  appliesTo: ["service"],
  contributes: {
    detect: { files: ["package.json"], dependencies: ["zod"] },
    typeMappings,
    constraintMappings,
    modelDeclaration: {
      id: STYLE,
      strategy: STYLE,
      imports: IMPORTS,
      ...SHAPE,
      validation: "schema",
      schemaExpression: "{typeName}Schema",
    },
    declarationStyles: [
      {
        id: STYLE,
        label: "Zod schema",
        description: "A runtime schema; the TypeScript type is inferred from it.",
        badge: "ZOD",
        imports: IMPORTS,
      },
    ],
  },
  recognizes: RECOGNIZES,
});

export default manifestSource;
