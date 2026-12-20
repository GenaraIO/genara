import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

import type { ProjectSpecification } from "@genara-io/model";
import { buildMinimalModel, cleanup, render, SERVICE_ID } from "./_template-helper";

type Model = Record<string, Record<string, Record<string, unknown>>>;

async function renderController(change: (model: Model) => void): Promise<string> {
  const model = buildMinimalModel() as unknown as Model;
  change(model);
  const result = await render(model as unknown as ProjectSpecification);
  try {
    return await readFile(join(result.outDir, "src/user-session.controller.ts"), "utf8");
  } finally {
    await cleanup(result.tmp);
  }
}

const endpoint = (id: string, name: string, method: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  method,
  path: `/${id}`,
  serviceId: SERVICE_ID,
  ...extra,
});

test("a repeated or digit-leading name becomes a valid method", async () => {
  const controller = await renderController((model) => {
    model.endpoints = {
      a: endpoint("a", "import", "POST"),
      b: endpoint("b", "import", "DELETE"),
      c: endpoint("c", "2fa", "HEAD"),
    };
  });
  expect(controller).toContain('@Post("/a")\nimport(');
  expect(controller).toContain('@Delete("/b")\nimport2(');
  expect(controller).toContain('@Head("/c")\nhandle2fa(');
  expect(controller).not.toContain("@nestjs/swagger");
});

test("responses add no swagger decorator and no import of a response-only type", async () => {
  const controller = await renderController((model) => {
    model.dataTypes!.dtOut = { id: "dtOut", name: "Session Out", isPredefined: false };
    model.endpointResponseDataTypeAssociations = {
      r1: { id: "r1", endpointId: "ep1", dataTypeId: "dtOut", httpStatusCode: 201 },
      r2: { id: "r2", endpointId: "ep1", dataTypeId: "STRING" },
    };
  });
  expect(controller).not.toContain("@nestjs/swagger");
  expect(controller).not.toContain("ApiResponse");
  expect(controller).not.toContain("SessionOut");
});

test("a predefined body is typed as a TypeScript scalar and gets no DTO file", async () => {
  const model = buildMinimalModel() as unknown as Model;
  model.endpoints!.ep1!.bodyDatatypeId = "STRING";
  const result = await render(model as unknown as ProjectSpecification);
  try {
    const controller = await readFile(join(result.outDir, "src/user-session.controller.ts"), "utf8");
    expect(controller).toContain("@Body() body: string");
    expect(result.files.filter((file) => file.startsWith("src/dto/"))).toEqual([]);
  } finally {
    await cleanup(result.tmp);
  }
});

test("an association whose variable is gone is skipped, not a crash", async () => {
  const controller = await renderController((model) => {
    model.variableServiceAssociations!.gone = { id: "gone", serviceId: SERVICE_ID, variableId: "missing" };
  });
  expect(controller).toContain("export class UserSessionController");
});

test("a form wins over a body, and the dropped body is not imported", async () => {
  const controller = await renderController((model) => {
    model.dataTypes!.dtForm = { id: "dtForm", name: "Upload Form", isPredefined: false };
    model.endpoints!.ep1!.formDatatypeId = "dtForm";
  });
  expect(controller).toContain("@Body() formdata: UploadForm");
  expect(controller).not.toContain("@Body() body");
  expect(controller).not.toContain("CreateSessionRequest");
});

test("the path is written with one leading slash and no empty segment", async () => {
  const controller = await renderController((model) => {
    model.endpoints = { a: endpoint("a", "list", "GET", { path: "sessions//:id/" }), b: endpoint("b", "root", "GET", { path: "" }) };
  });
  expect(controller).toContain('@Get("/sessions/:id")');
  expect(controller).toContain('@Get("/")');
});

/** Type-checks a rendered controller alone: every import is an untyped `any` module, so TS2307 and TS2709 (its names used as types) are ignored. */
function checkController(source: string): string[] {
  const files: Record<string, string> = { "/controller.ts": source, "/stubs.d.ts": "declare module '*';" };
  const options: ts.CompilerOptions = { experimentalDecorators: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, noEmit: true, strict: false, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = (name, version) => (files[name] === undefined ? undefined : ts.createSourceFile(name, files[name]!, version));
  host.fileExists = (name) => files[name] !== undefined;
  host.readFile = (name) => files[name];
  const program = ts.createProgram(["/controller.ts", "/stubs.d.ts"], options, host);
  return [...program.getSemanticDiagnostics(), ...program.getSyntacticDiagnostics()]
    .filter((diagnostic) => diagnostic.code !== 2307 && diagnostic.code !== 2709)
    .map((diagnostic) => `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`);
}

test("a DTO named like a Nest import keeps its name and the Nest import gets an alias", async () => {
  const controller = await renderController((model) => {
    model.dataTypes!.dtQuery = { id: "dtQuery", name: "Query", isPredefined: false };
    model.dataTypes!.dtCtl = { id: "dtCtl", name: "Controller", isPredefined: false };
    model.endpoints = { a: endpoint("a", "search", "GET", { queryParamDatatypeId: "dtQuery", bodyDatatypeId: "dtCtl" }) };
  });
  expect(controller).toContain("import {\n  Body,\n  Controller as Controller2,\n  Get,\n  Query as Query2,\n} from '@nestjs/common';");
  expect(controller).toContain("import { Query } from './dto/query.dto';");
  expect(controller).toContain("import { Controller } from './dto/controller.dto';");
  expect(controller).toContain("@Controller2()\nexport class UserSessionController");
  expect(controller).toContain("@Body() body: Controller,@Query2() query: Query");
  expect(checkController(controller)).toEqual([]);
});

test("an endpoint named constructor becomes a method, not a second constructor", async () => {
  const controller = await renderController((model) => {
    model.endpoints = { a: endpoint("a", "constructor", "GET") };
  });
  expect(controller).toContain('@Get("/a")\nconstructor_(');
  expect(checkController(controller)).toEqual([]);
});

test("the route path is a string literal whatever it holds", async () => {
  const controller = await renderController((model) => {
    model.endpoints = { a: endpoint("a", "quoted", "GET", { path: '/a"b\\c/:id' }), b: endpoint("b", "plain", "GET", { path: "/sessions/:id" }) };
  });
  expect(controller).toContain('@Get("/a\\"b\\\\c/:id")');
  expect(controller).toContain('@Get("/sessions/:id")');
  expect(checkController(controller)).toEqual([]);
});

test("a handler named like the injected service property gets a counter", async () => {
  const controller = await renderController((model) => {
    model.endpoints = { a: endpoint("a", "user session", "GET"), b: endpoint("b", "userSession", "POST") };
  });
  expect(controller).toContain("constructor(private readonly userSession:  UserSessionService) {}");
  expect(controller).toContain('@Get("/a")\nuserSession2(');
  expect(controller).toContain('@Post("/b")\nuserSession3(');
  expect(checkController(controller)).toEqual([]);
});
