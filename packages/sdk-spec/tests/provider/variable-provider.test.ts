import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import { freshAPI, mkVariable } from "./test-helpers.js";

describe("VariableProvider", () => {
  let api: ProjectSpecificationAPI;

  beforeEach(() => {
    api = freshAPI();
    api.variableProvider.add(mkVariable("DB_URL"));
  });

  it("adds and retrieves a variable", () => {
    expect(api.variableProvider.get("DB_URL").name).toBe("DB_URL");
  });

  it("list returns all variables", () => {
    api.variableProvider.add(mkVariable("API_KEY"));
    expect(Object.keys(api.variableProvider.list())).toHaveLength(2);
  });

  it("exists returns true for an existing variable", () => {
    expect(api.variableProvider.exists("DB_URL")).toBe(true);
  });

  it("exists returns false for a missing variable", () => {
    expect(api.variableProvider.exists("NOPE")).toBe(false);
  });

  it("delete removes a variable", () => {
    api.variableProvider.delete("DB_URL");
    expect(api.variableProvider.exists("DB_URL")).toBe(false);
  });

  it("delete returns false for a non-existent variable", () => {
    expect(api.variableProvider.delete("NOPE")).toBe(false);
  });

  it("findByName returns partial matches", () => {
    api.variableProvider.add(mkVariable("DB_HOST"));
    expect(Object.keys(api.variableProvider.findByName("DB_"))).toHaveLength(2);
    expect(Object.keys(api.variableProvider.findByName("URL"))).toHaveLength(1);
  });

  it("count is correct", () => {
    expect(api.variableProvider.count()).toBe(1);
    api.variableProvider.add(mkVariable("API_KEY"));
    expect(api.variableProvider.count()).toBe(2);
  });

  it("throws when getting a non-existent variable", () => {
    expect(() => api.variableProvider.get("NOPE")).toThrow();
  });

  it("findByPattern returns variables whose names match a regex", () => {
    api.variableProvider.add(mkVariable("DB_HOST"));
    api.variableProvider.add(mkVariable("API_KEY"));
    const result = api.variableProvider.findByPattern(/^DB_/);
    expect(Object.keys(result)).toContain("DB_URL");
    expect(Object.keys(result)).toContain("DB_HOST");
    expect(Object.keys(result)).not.toContain("API_KEY");
  });

  it("findByService returns variables associated with a service", () => {
    api.project.variableServiceAssociations["assoc-1"] = {
      serviceId: "svc-1",
      variableId: "DB_URL",
    };
    const result = api.variableProvider.findByService("svc-1");
    expect(Object.keys(result)).toContain("DB_URL");
  });

  it("findByService returns empty when no association exists for the service", () => {
    const result = api.variableProvider.findByService("svc-unknown");
    expect(Object.keys(result)).toHaveLength(0);
  });

  it("findByService inherits the project default when the association has no own value", () => {
    api.variableProvider.set(mkVariable("PORT", "3000"));
    api.project.variableServiceAssociations["assoc-1"] = {
      serviceId: "svc-1",
      variableId: "PORT",
    };
    expect(api.variableProvider.findByService("svc-1").PORT!.value).toBe(
      "3000",
    );
  });

  it("findByService prefers the association's own value over the project default", () => {
    api.variableProvider.set(mkVariable("PORT", "3000"));
    api.project.variableServiceAssociations["assoc-1"] = {
      serviceId: "svc-1",
      variableId: "PORT",
      overrideValue: "4000",
    };
    expect(api.variableProvider.findByService("svc-1").PORT!.value).toBe(
      "4000",
    );
    // findByService copies instead of mutating, so the project default survives.
    expect(api.variableProvider.get("PORT").value).toBe("3000");
  });

  it("findByService treats an empty own value as deliberate, not as inherit", () => {
    api.variableProvider.set(mkVariable("PORT", "3000"));
    api.project.variableServiceAssociations["assoc-1"] = {
      serviceId: "svc-1",
      variableId: "PORT",
      overrideValue: "",
    };
    expect(api.variableProvider.findByService("svc-1").PORT!.value).toBe("");
  });
});
