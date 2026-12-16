import { describe, it, expect } from "bun:test";
import {
  cronJobLayout,
  isCronSchedule,
  isWorkflowCronJobElement,
  workflowIssues,
  WorkflowCronJobElementSchema,
  WorkflowElementSchema,
} from "@/types/index.js";

describe("isCronSchedule", () => {
  it.each([
    "* * * * *",
    "30 3 * * *",
    "*/15 * * * *",
    "0 9-17 * * 1-5",
    "0 0 1,15 * *",
    "0 12 * 1-12/3 0",
    "0 0 * * 7",
    "  5 4 * * *  ",
  ])("accepts %p", (schedule) => {
    expect(isCronSchedule(schedule)).toBe(true);
  });

  it.each([
    ["", "empty"],
    ["* * * *", "four fields"],
    ["* * * * * *", "six fields, the seconds form"],
    ["60 * * * *", "minute out of range"],
    ["* 24 * * *", "hour out of range"],
    ["* * 0 * *", "day of month below 1"],
    ["* * * 13 *", "month out of range"],
    ["* * * * 8", "day of week out of range"],
    ["5-1 * * * *", "reversed range"],
    ["*/0 * * * *", "zero step"],
    ["@daily", "macro"],
    ["0 0 * JAN MON", "names"],
    ["0 0 * * 1;rm", "foreign characters"],
  ])("refuses %p (%s)", (schedule) => {
    expect(isCronSchedule(schedule)).toBe(false);
  });
});

const at = { x: 0, y: 0 };

describe("WorkflowCronJobElementSchema", () => {
  it("parses an element that points at a cron job and round-trips through the union", () => {
    const element = {
      type: "cronJob" as const,
      cronJobId: "c-1",
      position: at,
    };
    expect(WorkflowCronJobElementSchema.parse(element)).toEqual(element);
    expect(WorkflowElementSchema.parse(element).type).toBe("cronJob");
  });

  it.each([
    [{ cronJobId: "" }, "Cron job ID is required"],
    [{ cronJobId: "bad id!" }, "Invalid cron job ID format"],
  ])("rejects %p", (overrides, message) => {
    const result = WorkflowCronJobElementSchema.safeParse({
      ...{ type: "cronJob", cronJobId: "c-1", position: at },
      ...overrides,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toContain(
      message,
    );
  });

  it("is recognised by its guard, and an event is not", () => {
    expect(
      isWorkflowCronJobElement(
        WorkflowCronJobElementSchema.parse({
          type: "cronJob",
          cronJobId: "c-1",
          position: at,
        }),
      ),
    ).toBe(true);
    expect(
      isWorkflowCronJobElement({
        type: "event",
        eventId: "e-1",
        eventType: "start",
        position: at,
      }),
    ).toBe(false);
  });
});

const flow = (
  connectors: Record<string, { originId: string; destinationId: string }>,
) =>
  ({
    name: "Nightly",
    elements: {
      cron: { type: "cronJob", cronJobId: "c-1", position: at },
      a: { type: "process", processId: "p-a", position: at },
      b: { type: "process", processId: "p-b", position: at },
      ep: { type: "endpoint", endpointId: "e-1", position: at },
    },
    connectors,
  }) as unknown as Parameters<typeof cronJobLayout>[0]["workflows"][string];

const base = {
  endpoints: { "e-1": { serviceId: "s-1" } },
  processes: {
    "p-a": { name: "Alpha", serviceId: "s-1" },
    "p-b": { name: "Beta", serviceId: "s-2" },
  },
  cronJobs: {
    "c-1": {
      name: "nightly",
      schedule: "0 3 * * *",
      timezone: "Europe/Berlin",
    },
    "c-2": { name: "idle", schedule: "0 4 * * 1" },
  },
};

describe("cronJobLayout", () => {
  it("lists the processes a cron job's arrows reach, once each, n:m across workflows", () => {
    const first = flow({
      k1: { originId: "cron", destinationId: "b" },
      k2: { originId: "cron", destinationId: "a" },
    });
    const second = flow({ k1: { originId: "cron", destinationId: "a" } });
    expect(
      cronJobLayout({ ...base, workflows: { w1: first, w2: second } }),
    ).toEqual(
      [
        {
          id: "c-2",
          name: "idle",
          schedule: "0 4 * * 1",
          timezone: "UTC",
          processes: [],
        },
        {
          id: "c-1",
          name: "nightly",
          schedule: "0 3 * * *",
          timezone: "Europe/Berlin",
          processes: [
            { id: "p-a", name: "Alpha", serviceId: "s-1" },
            { id: "p-b", name: "Beta", serviceId: "s-2" },
          ],
        },
      ].sort((a, b) => a.name.localeCompare(b.name)),
    );
  });

  it("skips an arrow to a non-process, to an unknown process, or from an unknown cron job", () => {
    const unknown = {
      ...flow({
        k1: { originId: "cron", destinationId: "ep" },
        k2: { originId: "cron", destinationId: "a" },
      }),
    } as unknown as Parameters<typeof cronJobLayout>[0]["workflows"][string];
    expect(
      cronJobLayout({ ...base, workflows: { w: unknown } }).find(
        (entry) => entry.id === "c-1",
      )!.processes,
    ).toEqual([{ id: "p-a", name: "Alpha", serviceId: "s-1" }]);
    expect(
      cronJobLayout({
        ...base,
        processes: {},
        workflows: {
          w: flow({ k1: { originId: "cron", destinationId: "a" } }),
        },
      })[1]!.processes,
    ).toEqual([]);
    expect(
      cronJobLayout({
        ...base,
        cronJobs: {},
        workflows: {
          w: flow({ k1: { originId: "cron", destinationId: "a" } }),
        },
      }),
    ).toEqual([]);
    expect(
      cronJobLayout({ workflows: {}, endpoints: {}, processes: {} }),
    ).toEqual([]);
    expect(
      cronJobLayout({
        ...base,
        processes: { "p-a": {} },
        workflows: {
          w: flow({ k1: { originId: "cron", destinationId: "a" } }),
        },
      })[1]!.processes,
    ).toEqual([{ id: "p-a", name: "p-a", serviceId: "" }]);
  });
});

describe("workflowIssues for cron jobs", () => {
  it("reports an element naming a missing cron job and an arrow to a non-process", () => {
    const wf = flow({
      k1: { originId: "cron", destinationId: "ep" },
      k2: { originId: "cron", destinationId: "a" },
    });
    expect(
      workflowIssues({ ...base, cronJobs: {}, workflows: { w: wf } }),
    ).toEqual([
      [
        ["w", "elements", "cron", "cronJobId"],
        "Element names a cron job that does not exist",
      ],
      [["w", "connectors", "k1"], "A cron job's arrow must point at a process"],
    ]);
    expect(workflowIssues({ ...base, workflows: { w: wf } })).toEqual([
      [["w", "connectors", "k1"], "A cron job's arrow must point at a process"],
    ]);
  });
});
