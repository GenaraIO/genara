import { describe, expect, it } from "bun:test";
import { buildReachNote } from "../src/reach-note";
import type { Workflow, WorkflowPalette } from "../src/api";

const palette = (endpoints: { id: string; label: string; serviceId?: string }[], databases: { id: string; label: string }[] = []) =>
  ({ endpoints, databases, events: [], processes: [] }) as WorkflowPalette;

const workflow = (elements: [string, Workflow["elements"][number]["type"], string?][], arrows: [string, string][]): Workflow => ({
  id: "wf",
  name: "wf",
  description: "",
  elements: elements.map(([id, type, refId]) => ({ id, type, label: id, ...(refId ? { refId } : {}) })),
  connectors: arrows.map(([originId, destinationId], index) => ({ id: `c-${index}`, originId, destinationId })),
});

describe("buildReachNote", () => {
  it("counts an arrow into the endpoint or into its whole service, and an arrow into the database", () => {
    const drawn = workflow(
      [["world", "actor"], ["api", "service", "s-api"], ["one", "endpoint", "e-web"], ["web", "service", "s-web"], ["db", "database", "d-1"]],
      [["world", "api"], ["world", "one"], ["web", "db"]],
    );
    const note = buildReachNote(
      [drawn],
      palette(
        [{ id: "e-1", label: "GET /a", serviceId: "s-api" }, { id: "e-web", label: "GET /", serviceId: "s-web" }, { id: "e-2", label: "GET /b", serviceId: "s-web" }],
        [{ id: "d-1", label: "shop" }],
      ),
    );
    expect(note).toBe("No arrow reaches the endpoint GET /b, neither into the endpoint nor into its whole service: a render gives it no route. Draw an arrow from the actor World (public) or a calling service.");
  });

  it("names an unreached database, ignores arrows from a step that is gone, and shortens a long list", () => {
    const drawn = workflow([["db", "database", "d-1"], ["e", "endpoint", "e-0"], ["bare", "endpoint"]], [["gone", "db"], ["gone", "e"], ["e", "bare"]]);
    const endpoints = Array.from({ length: 12 }, (_, index) => ({ id: `e-${index}`, label: `GET /${index}` }));
    const note = buildReachNote([drawn], palette(endpoints, [{ id: "d-1", label: "shop" }]))!;
    expect(note).toContain("No arrow reaches 12 endpoints GET /0, GET /1");
    expect(note).toContain("GET /9 and 2 more");
    expect(note).toContain("No arrow reaches the database shop");
  });

  it("stays silent when everything is reached", () => {
    expect(buildReachNote([], palette([]))).toBeUndefined();
  });
});
