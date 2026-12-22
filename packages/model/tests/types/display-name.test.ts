import { describe, expect, it } from "bun:test";
import { CronJobSchema, ProcessSchema, WorkflowSchema, displayNameType } from "@/types/index.js";

const entries = {
  workflow: (name: string) => WorkflowSchema.safeParse({ name, elements: {}, connectors: {} }),
  process: (name: string) => ProcessSchema.safeParse({ name, description: "", serviceId: "svc-1" }),
  "cron job": (name: string) => CronJobSchema.safeParse({ name, schedule: "0 3 * * *" }),
};

describe("the name of a workflow, process and cron job takes what the platform takes", () => {
  it.each(["Datentyp ändern", "Bestellung prüfen", "Größe", "Café crème", "注文", "order-sync", "a+b", "_draft", "Ship 🚀"])("accepts %p", (name) => {
    expect(displayNameType.safeParse(name).success).toBe(true);
    for (const parse of Object.values(entries)) expect(parse(name).success).toBe(true);
  });

  it.each([
    ["", "empty"],
    ["   ", "only spaces"],
    ["-lead", "a dash first"],
    ["a.b", "a dot"],
    ["a/b", "a slash"],
    ["a|b", "a pipe"],
    ["a\u200Bb", "a zero-width space"],
    ["a\u200Db", "a zero-width joiner on its own, which the pattern allows but the invisible check refuses"],
    ["x".repeat(101), "101 chars"],
  ])("refuses %p (%s)", (name) => {
    expect(displayNameType.safeParse(name).success).toBe(false);
    for (const parse of Object.values(entries)) expect(parse(name).success).toBe(false);
  });

  it("stores the trimmed name and counts its length after trimming", () => {
    expect(displayNameType.parse("  Datentyp ändern  ")).toBe("Datentyp ändern");
    expect(displayNameType.safeParse(` ${"x".repeat(100)} `).success).toBe(true);
  });
});
