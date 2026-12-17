// trackDependencies.test.ts;
import { describe, test, expect } from "bun:test";
import { getFormatableRegexString } from "@/formatable-regex";
import { dedent } from "@/formatting/dedent";
import { log } from "console";

describe("formatable regex  test ", () => {
  test("that the correct regex will be generated", () => {
    const component1 = dedent`
        line1elem1 line1elem2
        line2
         line3
           line4  
    `;
    log("Component1:", component1 + "---");
    const regexString = getFormatableRegexString(component1);
    const regex = new RegExp(regexString);
    expect(
      regex.test(`line1elem1    line1elem2
    line2
    line3
    line4
    `),
    ).toBe(true);

    expect(
      regex.test(`line1elem1 line1elem2 
    line2
    line3
    line4
    `),
    ).toBe(true);
    expect(regex.test(`line1elem1      line1elem2 line2 line3 line4 `)).toBe(
      true,
    );
    expect(
      regex.test(`line1elem1line1elem2
    line2 
    line3
    line4
    `),
    ).toBe(false);
    expect(
      regex.test(` line1elem1    line1elem2
    line2
    line3
    
    line4
    `),
    ).toBe(true);
  });

  test("that spaces and linebreaks are handled correctly", () => {
    const nospace_before_linebreak = dedent`
        a
    `;

    const space_before_linebreak = dedent`
        a  
    `;
    const no_space_regexString = getFormatableRegexString(
      nospace_before_linebreak,
    );
    const no_space_regex = new RegExp(no_space_regexString);
    expect(no_space_regex.test(`a`)).toBe(true);
    expect(no_space_regex.test(` a   `)).toBe(true);

    const space_regexString = getFormatableRegexString(space_before_linebreak);
    const space_regex = new RegExp(space_regexString);
    expect(space_regex.test(`a`)).toBe(false);
    expect(space_regex.test(` a   `)).toBe(true);
    expect(
      space_regex.test(` a
      `),
    ).toBe(true);
  });
});

describe("getFormatableRegexString (unit)", () => {
  describe("positive", () => {
    test("replaces a single space with \\s+", () => {
      expect(getFormatableRegexString("a b")).toBe("a\\s+b");
    });

    test("collapses a mixed run of whitespace into one \\s+", () => {
      expect(getFormatableRegexString("a \t\n b")).toBe("a\\s+b");
    });

    test("converts leading and trailing whitespace as well", () => {
      expect(getFormatableRegexString("  a  ")).toBe("\\s+a\\s+");
    });

    test("the result tolerates any amount of whitespace when matched", () => {
      const re = new RegExp(`^${getFormatableRegexString("a b")}$`);
      expect(re.test("a   b")).toBe(true);
      expect(re.test("a\tb")).toBe(true);
    });
  });

  describe("negative", () => {
    test("leaves whitespace-free strings unchanged", () => {
      expect(getFormatableRegexString("a_b-c.d")).toBe("a_b-c.d");
    });

    test("the result still requires whitespace where it was present", () => {
      const re = new RegExp(`^${getFormatableRegexString("a b")}$`);
      expect(re.test("ab")).toBe(false);
    });
  });
});
