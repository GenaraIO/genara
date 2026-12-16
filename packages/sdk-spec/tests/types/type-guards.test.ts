import { describe, it, expect } from "bun:test";
import {
  isWorkflowActorElement,
  isWorkflowEndpointElement,
  isWorkflowEventElement,
  isWorkflowProcessElement,
} from "@/types/index.js";

const pos = { x: 0, y: 0 };

describe("isWorkflowActorElement", () => {
  it("returns true for a valid actor element", () => {
    expect(
      isWorkflowActorElement({
        type: "actor",
        name: "User",
        description: "A user",
        position: pos,
      }),
    ).toBe(true);
  });

  it("returns false for an endpoint element", () => {
    expect(
      isWorkflowActorElement({
        type: "endpoint",
        endpointId: "ep-1",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for an event element", () => {
    expect(
      isWorkflowActorElement({
        type: "event",
        eventId: "evt-1",
        eventType: "start",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for a process element", () => {
    expect(
      isWorkflowActorElement({
        type: "process",
        processId: "proc-1",
        position: pos,
      }),
    ).toBe(false);
  });
});

describe("isWorkflowEndpointElement", () => {
  it("returns true for a valid endpoint element", () => {
    expect(
      isWorkflowEndpointElement({
        type: "endpoint",
        endpointId: "ep-1",
        position: pos,
      }),
    ).toBe(true);
  });

  it("returns false for an actor element", () => {
    expect(
      isWorkflowEndpointElement({
        type: "actor",
        name: "User",
        description: "",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for an event element", () => {
    expect(
      isWorkflowEndpointElement({
        type: "event",
        eventId: "evt-1",
        eventType: "start",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for a process element", () => {
    expect(
      isWorkflowEndpointElement({
        type: "process",
        processId: "proc-1",
        position: pos,
      }),
    ).toBe(false);
  });
});

describe("isWorkflowEventElement", () => {
  it("returns true for a valid event element", () => {
    expect(
      isWorkflowEventElement({
        type: "event",
        eventId: "evt-1",
        eventType: "start",
        position: pos,
      }),
    ).toBe(true);
  });

  it("returns false for an actor element", () => {
    expect(
      isWorkflowEventElement({
        type: "actor",
        name: "User",
        description: "",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for an endpoint element", () => {
    expect(
      isWorkflowEventElement({
        type: "endpoint",
        endpointId: "ep-1",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for a process element", () => {
    expect(
      isWorkflowEventElement({
        type: "process",
        processId: "proc-1",
        position: pos,
      }),
    ).toBe(false);
  });
});

describe("isWorkflowProcessElement", () => {
  it("returns true for a valid process element", () => {
    expect(
      isWorkflowProcessElement({
        type: "process",
        processId: "proc-1",
        position: pos,
      }),
    ).toBe(true);
  });

  it("returns false for an actor element", () => {
    expect(
      isWorkflowProcessElement({
        type: "actor",
        name: "User",
        description: "",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for an endpoint element", () => {
    expect(
      isWorkflowProcessElement({
        type: "endpoint",
        endpointId: "ep-1",
        position: pos,
      }),
    ).toBe(false);
  });

  it("returns false for an event element", () => {
    expect(
      isWorkflowProcessElement({
        type: "event",
        eventId: "evt-1",
        eventType: "start",
        position: pos,
      }),
    ).toBe(false);
  });
});
