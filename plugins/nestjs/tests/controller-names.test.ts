import { expect, test } from "bun:test";
import ts from "typescript";

import { listTargets } from "../src/call-plan";
import { planCalls } from "../src/resources/calls";
import { planApp } from "../src/resources/plan-app";
import { controllerTs, serviceTs } from "../src/resources/render";
import { buildMinimalModel, SERVICE_ID } from "./_template-helper";

type Model = Record<string, Record<string, Record<string, unknown>>>;

/** The controller and the service of the one resource the endpoints of the model make. */
function renderResource(change: (model: Model) => void): { controller: string; service: string } {
  const model = buildMinimalModel() as unknown as Model;
  change(model);
  const spec = model as unknown as Parameters<typeof planApp>[0];
  const { resources } = planApp(spec, { name: "User Session", dir: "services/User Session", serviceIds: [SERVICE_ID], grouped: false });
  expect(resources).toHaveLength(1);
  return { controller: controllerTs(spec, resources[0]!, {}), service: serviceTs(spec, resources[0]!, {}, { calls: planCalls(spec, listTargets(spec), resources, [], [], {}), resources, clients: [], brokers: [] }) };
}

const renderController = (change: (model: Model) => void): string => renderResource(change).controller;

const endpoint = (id: string, name: string, method: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  method,
  path: `/sessions/${id}`,
  serviceId: SERVICE_ID,
  ...extra,
});

test("a repeated or digit-leading name becomes a valid method", () => {
  const controller = renderController((model) => {
    model.endpoints = {
      a: endpoint("a", "import", "POST"),
      b: endpoint("b", "import", "DELETE"),
      c: endpoint("c", "2fa", "HEAD"),
    };
  });
  expect(controller).toContain("@Post('/sessions/a')\n  import(");
  expect(controller).toContain("@Delete('/sessions/b')\n  import2(");
  expect(controller).toContain("@Head('/sessions/c')\n  handle2fa(");
  expect(controller).not.toContain("@nestjs/swagger");
});

test("the type of an answer is imported as a type and adds no swagger decorator", () => {
  const controller = renderController((model) => {
    model.dataTypes!.dtOut = { id: "dtOut", name: "Session Out", isPredefined: false };
    model.endpointResponseDataTypeAssociations = {
      r1: { id: "r1", endpointId: "ep1", dataTypeId: "dtOut", httpStatusCode: 201 },
      r2: { id: "r2", endpointId: "ep1", dataTypeId: "STRING", httpStatusCode: 404 },
    };
  });
  expect(controller).not.toContain("ApiResponse");
  expect(controller).toContain("): Promise<SessionOut> {");
});

test("a predefined body is typed as a TypeScript scalar", () => {
  const controller = renderController((model) => {
    model.endpoints!.ep1!.bodyDatatypeId = "STRING";
  });
  expect(controller).toContain("@Body() body: string");
  expect(controller).not.toContain("/dto/");
});

test("a form wins over a body, and the dropped body is not imported", () => {
  const controller = renderController((model) => {
    model.dataTypes!.dtForm = { id: "dtForm", name: "Upload Form", isPredefined: false };
    model.endpoints!.ep1!.formDatatypeId = "dtForm";
  });
  expect(controller).toContain("@Body() formdata: UploadForm");
  expect(controller).not.toContain("@Body() body");
  expect(controller).not.toContain("CreateSessionRequest");
});

test("the path is written with one leading slash and no empty segment", () => {
  const controller = renderController((model) => {
    model.endpoints = { a: endpoint("a", "list", "GET", { path: "sessions//:id/" }) };
  });
  expect(controller).toContain("@Get('/sessions/:id')");
});

/** Type-checks a rendered controller alone: every import is an untyped `any` module, so TS2307 and TS2709 (its names used as types) are ignored. */
function checkController(source: string): string[] {
  const files: Record<string, string> = { "/controller.ts": source, "/stubs.d.ts": "declare module '*';" };
  const options: ts.CompilerOptions = { experimentalDecorators: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, noEmit: true, strict: false, types: [] };
  const host = ts.createCompilerHost(options);
  // The files of the test from memory, the library of the language from the disk.
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (name, version) => (files[name] === undefined ? getSourceFile(name, version) : ts.createSourceFile(name, files[name]!, version));
  host.fileExists = (name) => files[name] !== undefined || fileExists(name);
  host.readFile = (name) => files[name] ?? readFile(name);
  const program = ts.createProgram(["/controller.ts", "/stubs.d.ts"], options, host);
  return [...program.getSemanticDiagnostics(), ...program.getSyntacticDiagnostics()]
    .filter((diagnostic) => diagnostic.code !== 2307 && diagnostic.code !== 2709)
    .map((diagnostic) => `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`);
}

test("a DTO named like a Nest import keeps its name and the Nest import gets an alias", () => {
  const controller = renderController((model) => {
    model.dataTypes!.dtQuery = { id: "dtQuery", name: "Query", isPredefined: false };
    model.dataTypes!.dtCtl = { id: "dtCtl", name: "Controller", isPredefined: false };
    model.endpoints = { a: endpoint("a", "search", "GET", { queryParamDatatypeId: "dtQuery", bodyDatatypeId: "dtCtl" }) };
  });
  expect(controller).toContain("import {\n  Body,\n  Controller as Controller2,\n  Get,\n  Query as Query2,\n} from '@nestjs/common';");
  expect(controller).toContain("import { Query } from '../dto/query.dto';");
  expect(controller).toContain("import { Controller } from '../dto/controller.dto';");
  expect(controller).toContain("@Controller2()\nexport class SessionsController");
  expect(controller).toContain("@Body() body: Controller, @Query2() query: Query");
  expect(checkController(controller)).toEqual([]);
});

test("an endpoint named constructor becomes a method, not a second constructor", () => {
  const controller = renderController((model) => {
    model.endpoints = { a: endpoint("a", "constructor", "GET") };
  });
  expect(controller).toContain("@Get('/sessions/a')\n  constructor_(");
  expect(checkController(controller)).toEqual([]);
});

test("the route path is a string literal whatever it holds", () => {
  const controller = renderController((model) => {
    model.endpoints = { a: endpoint("a", "quoted", "GET", { path: "/sessions/a'b\\c/:id" }) };
  });
  expect(controller).toContain("@Get('/sessions/a\\'b\\\\c/:id')");
  expect(checkController(controller)).toEqual([]);
});

test("a handler named like the injected service property gets a counter", () => {
  const controller = renderController((model) => {
    model.endpoints = { a: endpoint("a", "sessions", "GET"), b: endpoint("b", "Sessions", "POST") };
  });
  expect(controller).toContain("constructor(private readonly sessions: SessionsService) {}");
  expect(controller).toContain("@Get('/sessions/a')\n  sessions2(");
  expect(controller).toContain("@Post('/sessions/b')\n  sessions3(");
  expect(checkController(controller)).toEqual([]);
});

test("a method that owes an answer does not compile while it is empty, one without an answer does", () => {
  const { service } = renderResource((model) => {
    model.endpoints = { a: endpoint("a", "read", "GET"), b: endpoint("b", "remove", "DELETE") };
    model.endpointResponseDataTypeAssociations = {
      r1: { id: "r1", endpointId: "a", dataTypeId: "STRING", httpStatusCode: 200 },
      r2: { id: "r2", endpointId: "b", httpStatusCode: 204 },
    };
  });
  expect(service).toContain("  async read(): Promise<string> {}\n\n  async remove(): Promise<void> {}\n");
  // TS2355: a function whose declared type is not void has to return a value.
  expect(checkController(service)).toEqual([expect.stringContaining("TS2355")]);
});
