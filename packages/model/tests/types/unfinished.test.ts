import { describe, expect, it } from "bun:test";
import type { ElementRef } from "../../src/types/element-ref";
import { findUnfinishedIn } from "../../src/types/unfinished";

const pair = (from: ElementRef, to: ElementRef) => ({ from, to });
const ref = (type: ElementRef["type"], id: string, endpointKey?: string): ElementRef => ({ type, id, ...(endpointKey ? { endpointKey } : {}) });

const spec = {
  services: { app: {}, empty: {} },
  endpoints: { list: { serviceId: "app" }, hidden: { serviceId: "app" } },
  functions: { mail: { serviceId: "app" } },
  events: { placed: {}, unheard: {}, unsent: {}, nobody: {} },
  cronJobs: { nightly: {}, idle: {} },
  databases: { db: {}, spare: {} },
  externalTools: { stripe: {}, slack: {} },
  actors: { world: { identity: { kind: "public" as const } }, signed: { identity: { kind: "authenticated" as const } }, admin: { identity: { kind: "role" as const, role: "admin" } } },
  connections: {
    a: pair(ref("actor", "world"), ref("endpoint", "list")),
    b: pair(ref("endpoint", "list"), ref("event", "placed")),
    c: pair(ref("event", "placed"), ref("function", "mail")),
    d: pair(ref("endpoint", "hidden"), ref("event", "unheard")),
    e: pair(ref("event", "unsent"), ref("function", "mail")),
    f: pair(ref("cronJob", "nightly"), ref("function", "mail")),
    g: pair(ref("function", "mail"), ref("database", "db")),
    h: pair(ref("function", "mail"), ref("externalTool", "stripe", "charge")),
  },
};

describe("findUnfinished", () => {
  it("names what nothing is connected to, and why; an actor every project has is never missing", () => {
    expect(Object.fromEntries(findUnfinishedIn(spec))).toEqual({
      "service:empty": "service",
      "actor:admin": "actor",
      "cronJob:idle": "cronJob",
      "event:unheard": "unheard",
      "event:unsent": "unsent",
      "event:nobody": "event",
      "database:spare": "database",
      "externalTool:slack": "externalTool",
      "endpoint:hidden": "endpoint",
    });
  });

  it("reads a spec that has only some of its parts", () => {
    expect([...findUnfinishedIn({})]).toEqual([]);
    expect([...findUnfinishedIn({ services: { app: {} } })]).toEqual([["service:app", "service"]]);
  });
});
