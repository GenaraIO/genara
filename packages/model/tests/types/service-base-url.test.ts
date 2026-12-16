import { describe, it, expect } from "bun:test";
import { ServiceSchema, SPEC_VERSION } from "@/types/index.js";

const service = { name: "orders", description: "Takes orders" };

describe("ServiceSchema baseUrl", () => {
  it("keeps an optional base path", () => {
    expect(
      ServiceSchema.parse({ ...service, baseUrl: "/api/orders" }).baseUrl,
    ).toBe("/api/orders");
  });

  it("stays valid, and absent, without one", () => {
    const parsed = ServiceSchema.parse(service);
    expect(parsed.baseUrl).toBeUndefined();
    expect("baseUrl" in parsed).toBe(false);
  });

  it("rejects a base path without a leading slash or beyond 200 characters", () => {
    expect(() =>
      ServiceSchema.parse({ ...service, baseUrl: "api/orders" }),
    ).toThrow();
    expect(() =>
      ServiceSchema.parse({ ...service, baseUrl: `/${"a".repeat(200)}` }),
    ).toThrow();
  });

  it("is spec 12.1.0", () => {
    expect(SPEC_VERSION).toBe("12.1.0");
  });
});
