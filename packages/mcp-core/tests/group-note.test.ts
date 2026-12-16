import { describe, expect, it } from "bun:test";
import { buildGroupNote } from "../src/group-note";
import type { PluginInstallation } from "../src/api";

const nest = (groups: { name: string; serviceIds: string[] }[], enabled = true) =>
  [{ pluginId: "genara/nestjs", enabled, serviceIds: [], config: { rules: {}, options: { groups } }, serviceConfig: {} }] as unknown as PluginInstallation[];

describe("buildGroupNote", () => {
  it("names the groups when a new service is outside all of them", () => {
    const note = buildGroupNote(nest([{ name: "app", serviceIds: ["a"] }]), ["b"]);
    expect(note).toContain("This service is in no genara/nestjs group (groups: app)");
    expect(note).toContain("moves it under services/<group>");
  });

  it("counts several new services", () => {
    expect(buildGroupNote(nest([{ name: "app", serviceIds: ["a"] }]), ["b", "c"])).toContain("2 new services are in no genara/nestjs group");
  });

  it("stays silent inside a group, without groups and with nestjs off", () => {
    expect(buildGroupNote(nest([{ name: "app", serviceIds: ["a"] }]), ["a"])).toBeUndefined();
    expect(buildGroupNote(nest([]), ["b"])).toBeUndefined();
    expect(buildGroupNote(nest([{ name: "app", serviceIds: ["a"] }], false), ["b"])).toBeUndefined();
    expect(buildGroupNote([], ["b"])).toBeUndefined();
  });
});
