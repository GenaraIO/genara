import { describe, test, expect } from "bun:test";
import { excapeRegexString } from "@/escape-regex-string";

describe("excapeRegexString", () => {
  describe("positive", () => {
    test("escapes each individual regex metacharacter", () => {
      expect(excapeRegexString(".")).toBe("\\.");
      expect(excapeRegexString("*")).toBe("\\*");
      expect(excapeRegexString("+")).toBe("\\+");
      expect(excapeRegexString("?")).toBe("\\?");
      expect(excapeRegexString("(")).toBe("\\(");
      expect(excapeRegexString(")")).toBe("\\)");
      expect(excapeRegexString("[")).toBe("\\[");
      expect(excapeRegexString("]")).toBe("\\]");
      expect(excapeRegexString("{")).toBe("\\{");
      expect(excapeRegexString("}")).toBe("\\}");
      expect(excapeRegexString("^")).toBe("\\^");
      expect(excapeRegexString("$")).toBe("\\$");
      expect(excapeRegexString("|")).toBe("\\|");
      expect(excapeRegexString("\\")).toBe("\\\\");
      expect(excapeRegexString("/")).toBe("\\/");
      expect(excapeRegexString("-")).toBe("\\-");
    });

    test("escapes every metacharacter inside a mixed string", () => {
      expect(excapeRegexString("a.b*c+d?")).toBe("a\\.b\\*c\\+d\\?");
    });

    test("the escaped output matches the literal input when used as a regex", () => {
      const input = "a.b(c)+[d]";
      const re = new RegExp(`^${excapeRegexString(input)}$`);
      expect(re.test(input)).toBe(true);
    });
  });

  describe("negative", () => {
    test("leaves alphanumerics, spaces and underscores untouched", () => {
      expect(excapeRegexString("abc 123 _x")).toBe("abc 123 _x");
    });

    test("returns an empty string unchanged", () => {
      expect(excapeRegexString("")).toBe("");
    });

    test("escaped metacharacters no longer behave as wildcards", () => {
      // Unescaped, "a.c" would match "axc"; escaped it must only match the literal dot.
      const re = new RegExp(`^${excapeRegexString("a.c")}$`);
      expect(re.test("axc")).toBe(false);
      expect(re.test("a.c")).toBe(true);
    });
  });
});
