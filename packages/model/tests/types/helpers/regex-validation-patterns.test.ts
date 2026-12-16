import { describe, it, expect } from "bun:test";
import {
  pathPattern,
  fieldNamePattern,
  idPattern,
  headerKeyPattern,
  SAFE_PATH_CHARS,
} from "@/types/helpers/regex-validation-patterns.js";

/**
 * Regression tests for
 * open-libraries-project-specification-ts-src-types-helpers-regex-validation-patterns-ts.md
 * (fix done 2026-08-11, decision Q9: breaking changes plus migration allowed).
 * The three deviations the entry measured on 2026-08-08/-09/-11 are fixed here as expectations.
 * A later change then shows up instead of passing silently.
 */
describe("pathPattern — RFC 3986 pchar (section 3.3)", () => {
  it("accepts percent-encoding", () => {
    expect(pathPattern.test("/a%20b")).toBe(true);
  });

  it('accepts sub-delims and the unreserved "~"/"@"', () => {
    expect(pathPattern.test("/~a")).toBe(true);
    expect(pathPattern.test("/a@b")).toBe(true);
    expect(pathPattern.test("/a!b")).toBe(true);
    expect(pathPattern.test("/a$b")).toBe(true);
  });

  it('rejects RFC-6570 template characters ("{"/"}"), which RFC 3986 does not allow', () => {
    expect(pathPattern.test("/{id}")).toBe(false);
  });

  it("accepts a bare root path", () => {
    expect(pathPattern.test("/")).toBe(true);
  });

  // RFC 3986 dot-segments ("." / "..") are syntactically valid pchar
  // sequences — this pattern only enforces RFC 3986 syntax, not a
  // traversal/business rule. Whether "/../" should additionally be rejected
  // is a separate, not-yet-decided question (see the entry's own note).
  it("does not reject dot-segments — that is a separate, undecided business rule", () => {
    expect(pathPattern.test("/a/../b")).toBe(true);
  });
});

describe("fieldNamePattern — identifier, no longer tchar", () => {
  it("rejects the tchar punctuation the previous fassung let through", () => {
    // It passed fieldNamePattern and failed only at idPattern,
    // after field-provider.ts had built `field_<name>_<dataTypeId>` from it.
    for (const name of ["a!b", "a#b", "a.b", "a'b", "a|b"]) {
      expect(fieldNamePattern.test(name)).toBe(false);
      expect(idPattern.test(`field_${name}_dt1`)).toBe(false);
    }
    // `a-b` is not an identifier but passes idPattern, so it is not in the loop above.
    expect(fieldNamePattern.test("a-b")).toBe(false);
    // headerKeyPattern stays tchar, because HTTP headers are not identifiers.
    expect(headerKeyPattern.test("a!#$%&'*+-.^_`|~09AZaz")).toBe(true);
  });

  it("rejects a space and a leading digit", () => {
    expect(fieldNamePattern.test("user name")).toBe(false);
    expect(idPattern.test("user name")).toBe(false);
    expect(fieldNamePattern.test("2users")).toBe(false);
  });

  it("accepts an identifier, and the record key it produces passes idPattern", () => {
    for (const name of ["userName", "_internal", "user2"]) {
      expect(fieldNamePattern.test(name)).toBe(true);
      expect(idPattern.test(`field_${name}_dt1`)).toBe(true);
    }
  });
});

describe("SAFE_PATH_CHARS — \\p{Extended_Pictographic}, not \\p{Emoji}", () => {
  it('rejects "#" and "*", which the old \\p{Emoji} property let through', () => {
    expect(SAFE_PATH_CHARS.test("#")).toBe(false);
    expect(SAFE_PATH_CHARS.test("*")).toBe(false);
  });

  it("still accepts plain digits via \\p{N}, unrelated to the emoji fix", () => {
    expect(SAFE_PATH_CHARS.test("7")).toBe(true);
  });

  it("accepts a ZWJ emoji sequence (family emoji)", () => {
    expect(SAFE_PATH_CHARS.test("\u{1F468}‍\u{1F469}‍\u{1F467}")).toBe(true);
  });

  it("accepts a base+variation-selector emoji pair (heart)", () => {
    expect(SAFE_PATH_CHARS.test("❤️")).toBe(true);
  });
});
