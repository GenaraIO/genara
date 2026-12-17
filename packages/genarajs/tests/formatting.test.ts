// trackDependencies.test.ts;
import { describe, test, expect } from "bun:test";
import { trackDependencies } from "@/reverse-engineering/track-dependencies";
import { genara } from "@/index";

describe("formatting test ", () => {
  test("indentation should be applied over new lines", () => {
    const component1 = genara`
         line1
        line2
         line3
           line4  
    `;
    const component2 = genara`
        lineA
        lineB
        ---${component1}
        lineC
           lineD`;
    const expectation = genara`
        lineA
        lineB
        --- line1
           line2
            line3
              line4
        lineC
           lineD`;
    expect(component2().toString()).toBe(expectation().toString());
  });
});
