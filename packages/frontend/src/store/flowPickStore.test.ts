import { beforeEach, describe, expect, it } from "bun:test";
import { useFlowPickStore } from "./flowPickStore";

const { start, toggle, stop } = useFlowPickStore.getState();
const picks = () => useFlowPickStore.getState().picks.p;
beforeEach(() => useFlowPickStore.setState({ picks: {} }));

describe("choosing connections for a flow", () => {
  it("takes all of a line in, completes it, and takes it out when all of it is in", () => {
    start("p", ["a"]);
    toggle("p", ["a", "b"]);
    expect(picks()).toEqual(["a", "b"]);
    toggle("p", ["c"]);
    toggle("p", ["a", "b"]);
    expect(picks()).toEqual(["c"]);
  });

  it("keeps what is chosen when it is started again, until it ends", () => {
    toggle("p", ["a"]);
    start("p");
    expect(picks()).toEqual(["a"]);
    toggle("p", ["a"]);
    expect(picks()).toEqual([]);
    stop("p");
    expect(picks()).toBeUndefined();
  });
});
