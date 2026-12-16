import { describe, expect, it } from "bun:test";
import {
  ProjectSpecificationSchema,
  VariableSchema,
  variableIssues,
} from "@/types/index.js";

const source = (
  kind: "plaintext" | "secret" | "file",
  value: string,
  overrideValue?: string,
  fileName?: string,
) => ({
  variables: { v1: { kind, value, fileName } },
  variableServiceAssociations: { a1: { variableId: "v1", overrideValue } },
});

describe("VariableSchema kind", () => {
  it("accepts plaintext and secret", () => {
    expect(VariableSchema.parse({ name: "A", kind: "secret" }).kind).toBe(
      "secret",
    );
    expect(VariableSchema.parse({ name: "A", kind: "plaintext" }).kind).toBe(
      "plaintext",
    );
  });

  it("accepts a file with a plain file name and refuses a path or odd characters", () => {
    expect(
      VariableSchema.parse({
        name: "KEY_PATH",
        kind: "file",
        fileName: "private_key",
      }).fileName,
    ).toBe("private_key");
    expect(
      VariableSchema.parse({
        name: "KEY_PATH",
        kind: "file",
        fileName: "tls.crt",
      }).fileName,
    ).toBe("tls.crt");
    expect(() =>
      VariableSchema.parse({
        name: "K",
        kind: "file",
        fileName: "../etc/passwd",
      }),
    ).toThrow();
    expect(() =>
      VariableSchema.parse({ name: "K", kind: "file", fileName: "a/b" }),
    ).toThrow();
    expect(() =>
      VariableSchema.parse({ name: "K", kind: "file", fileName: ".hidden" }),
    ).toThrow();
    expect(() =>
      VariableSchema.parse({
        name: "K",
        kind: "file",
        fileName: "a".repeat(101),
      }),
    ).toThrow();
  });

  it("rejects the retired masked kind", () => {
    expect(() => VariableSchema.parse({ name: "A", kind: "masked" })).toThrow();
  });
});

describe("variableIssues", () => {
  it("accepts a secret without a value and a plaintext with one", () => {
    expect(variableIssues(source("secret", ""))).toEqual([]);
    expect(variableIssues(source("plaintext", "x", "y"))).toEqual([]);
  });

  it("flags a secret that carries a value", () => {
    expect(
      variableIssues(source("secret", "hunter2")).map(([path]) => path),
    ).toEqual([["variables", "v1", "value"]]);
  });

  it("flags a secret override and ignores an association without a variable", () => {
    expect(
      variableIssues(source("secret", "", "x")).map(([path]) => path),
    ).toEqual([["variableServiceAssociations", "a1", "overrideValue"]]);
    expect(
      variableIssues({
        variables: {},
        variableServiceAssociations: {
          a1: { variableId: "gone", overrideValue: "x" },
        },
      }),
    ).toEqual([]);
  });
});

describe("variableIssues, file variables", () => {
  it("accepts a file with a name and no value", () => {
    expect(
      variableIssues(source("file", "", undefined, "private_key")),
    ).toEqual([]);
  });

  it("flags a file without a name, a file with a value or an override, and a file name on another kind", () => {
    expect(variableIssues(source("file", "")).map(([path]) => path)).toEqual([
      ["variables", "v1", "fileName"],
    ]);
    expect(
      variableIssues(source("file", "pem", undefined, "k")).map(
        ([path]) => path,
      ),
    ).toEqual([["variables", "v1", "value"]]);
    expect(
      variableIssues(source("file", "", "x", "k")).map(([path]) => path),
    ).toEqual([["variableServiceAssociations", "a1", "overrideValue"]]);
    expect(
      variableIssues(source("secret", "", undefined, "k")).map(
        ([path]) => path,
      ),
    ).toEqual([["variables", "v1", "fileName"]]);
  });
});

describe("ProjectSpecificationSchema variables", () => {
  const empty = Object.fromEntries(
    Object.keys(ProjectSpecificationSchema.shape)
      .filter(
        (key) =>
          ![
            "id",
            "createdAt",
            "updatedAt",
            "name",
            "slug",
            "description",
          ].includes(key),
      )
      .map((key) => [key, {}]),
  );
  const spec = (variable: object, overrideValue?: string) => ({
    ...empty,
    name: "Shop",
    slug: "shop",
    plugins: undefined,
    variables: { v1: { name: "KEY", ...variable } },
    variableServiceAssociations: {
      a1: { serviceId: "s1", variableId: "v1", overrideValue },
    },
  });

  it("parses a secret without a value", () => {
    expect(
      ProjectSpecificationSchema.safeParse(spec({ kind: "secret" })).success,
    ).toBe(true);
  });

  it("rejects a secret that carries a value or an override", () => {
    const withValue = ProjectSpecificationSchema.safeParse(
      spec({ kind: "secret", value: "sk_live" }),
    );
    expect(withValue.error?.issues.map((issue) => issue.path)).toEqual([
      ["variables", "v1", "value"],
    ]);

    const withOverride = ProjectSpecificationSchema.safeParse(
      spec({ kind: "secret" }, "x"),
    );
    expect(withOverride.error?.issues.map((issue) => issue.path)).toEqual([
      ["variableServiceAssociations", "a1", "overrideValue"],
    ]);
  });

  it("parses a file variable and rejects one without a name", () => {
    expect(
      ProjectSpecificationSchema.safeParse(
        spec({ kind: "file", fileName: "private_key" }),
      ).success,
    ).toBe(true);
    const missing = ProjectSpecificationSchema.safeParse(
      spec({ kind: "file" }),
    );
    expect(missing.error?.issues.map((issue) => issue.path)).toEqual([
      ["variables", "v1", "fileName"],
    ]);
  });
});
