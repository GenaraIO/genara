import { describe, it, expect } from "bun:test";
import {
  connectionIdOf,
  connectionIssues,
  cronJobLayout,
  isCronSchedule,
  type ElementRef,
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

const cron = (id: string): ElementRef => ({ type: "cronJob", id });
const fn = (id: string): ElementRef => ({ type: "function", id });
const connections = (...links: [ElementRef, ElementRef][]) =>
  Object.fromEntries(links.map(([from, to]) => [connectionIdOf(from, to), { from, to }]));

const base = {
  endpoints: { "e-1": { serviceId: "s-1" } },
  functions: {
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
  it("lists the functions a cron job's connections start, n:m", () => {
    expect(
      cronJobLayout({ ...base, connections: connections([cron("c-1"), fn("p-b")], [cron("c-1"), fn("p-a")]) }),
    ).toEqual([
      { id: "c-2", name: "idle", schedule: "0 4 * * 1", timezone: "UTC", functions: [] },
      {
        id: "c-1",
        name: "nightly",
        schedule: "0 3 * * *",
        timezone: "Europe/Berlin",
        functions: [
          { id: "p-a", name: "Alpha", serviceId: "s-1" },
          { id: "p-b", name: "Beta", serviceId: "s-2" },
        ],
      },
    ]);
  });

  it("skips a connection to a non-function, to an unknown function, or from an unknown cron job", () => {
    const toEndpoint: [ElementRef, ElementRef] = [cron("c-1"), { type: "endpoint", id: "e-1" }];
    expect(
      cronJobLayout({ ...base, connections: connections(toEndpoint, [cron("c-1"), fn("p-a")]) }).find(
        (entry) => entry.id === "c-1",
      )!.functions,
    ).toEqual([{ id: "p-a", name: "Alpha", serviceId: "s-1" }]);
    expect(
      cronJobLayout({ ...base, functions: {}, connections: connections([cron("c-1"), fn("p-a")]) })[1]!.functions,
    ).toEqual([]);
    expect(cronJobLayout({ ...base, cronJobs: {}, connections: connections([cron("c-1"), fn("p-a")]) })).toEqual([]);
    expect(cronJobLayout({ connections: {}, functions: {} })).toEqual([]);
    expect(
      cronJobLayout({ ...base, functions: { "p-a": {} }, connections: connections([cron("c-1"), fn("p-a")]) })[1]!.functions,
    ).toEqual([{ id: "p-a", name: "p-a", serviceId: "" }]);
  });
});

describe("connectionIssues for cron jobs", () => {
  it("reports a missing cron job and a connection from a cron job to a non-function", () => {
    const toEndpoint: [ElementRef, ElementRef] = [cron("c-1"), { type: "endpoint", id: "e-1" }];
    const spec = { ...base, connections: connections(toEndpoint, [cron("c-1"), fn("p-a")]) };
    expect(connectionIssues({ ...spec, cronJobs: {} }).map(([path, message]) => [path.at(-1), message])).toEqual([
      ["from", "Connection names an element that does not exist"],
      [connectionIdOf(...toEndpoint), "These two kinds cannot be connected in this direction"],
      ["from", "Connection names an element that does not exist"],
    ]);
    expect(connectionIssues(spec).map(([, message]) => message)).toEqual([
      "These two kinds cannot be connected in this direction",
    ]);
  });
});
