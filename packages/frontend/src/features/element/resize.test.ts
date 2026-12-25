import { describe, expect, it } from "bun:test";
import { resized } from "./resize";

const frame = { left: 100, top: 100, w: 400, h: 400 };
const limits = { min: { w: 300, h: 240 }, within: { w: 1000, h: 800 }, margin: 10 };

describe("resized", () => {
  it("moves the side that is pulled and leaves the one across", () => {
    expect(resized(frame, "se", 50, 20, limits)).toEqual({ left: 100, top: 100, w: 450, h: 420 });
    expect(resized(frame, "nw", -50, 20, limits)).toEqual({ left: 50, top: 120, w: 450, h: 380 });
    expect(resized(frame, "e", 50, 99, limits)).toEqual({ left: 100, top: 100, w: 450, h: 400 });
  });

  it("stays on the screen and readable", () => {
    expect(resized(frame, "se", 5000, 5000, limits)).toEqual({ left: 100, top: 100, w: 890, h: 690 });
    expect(resized(frame, "nw", -5000, -5000, limits)).toEqual({ left: 10, top: 10, w: 490, h: 490 });
    expect(resized(frame, "w", 5000, 0, limits)).toEqual({ left: 200, top: 100, w: 300, h: 400 });
  });
});
