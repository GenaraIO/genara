import { describe, test, expect } from "bun:test";
import { buildSimpleSurrogate } from "@/surrogates";
import { AccessPath } from "@/reverse-engineering/access-path";

// A token for one key: "token_<key>_" plus six base-36 characters, nothing else.
const tokenOf = (key: string) => new RegExp(`^token_${key}_[a-z0-9]{1,6}$`);

describe("buildSimpleSurrogate", () => {
  test("builds a nested object along every accessed path", () => {
    const surrogate = buildSimpleSurrogate([
      new AccessPath(["service"]),
      new AccessPath(["service", "name"]),
    ]);

    expect(String(surrogate.service)).toMatch(tokenOf("service"));
    expect(String(surrogate.service.name)).toMatch(tokenOf("name"));
  });

  test("reuses a shared prefix instead of replacing it", () => {
    const surrogate = buildSimpleSurrogate([
      new AccessPath(["a", "x"]),
      new AccessPath(["a", "y"]),
    ]);

    expect(Object.keys(surrogate.a).sort()).toEqual(["toString", "x", "y"]);
  });

  test("gives a key named like an Object.prototype member its own surrogate", () => {
    const surrogate = buildSimpleSurrogate([
      new AccessPath(["constructor"]),
      new AccessPath(["constructor", "name"]),
    ]);

    expect(Object.hasOwn(surrogate, "constructor")).toBe(true);
    expect(String(surrogate.constructor.name)).toMatch(tokenOf("name"));
  });

  test("handles numeric array-style segments", () => {
    const surrogate = buildSimpleSurrogate([new AccessPath(["services", 0])]);

    expect(String(surrogate.services[0])).toMatch(tokenOf("0"));
  });
});
