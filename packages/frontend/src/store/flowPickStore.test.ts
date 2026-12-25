import { beforeEach, describe, expect, it } from "bun:test";
import { useFlowPickStore } from "./flowPickStore";

const { start, toggle, stop } = useFlowPickStore.getState();
const picks = () => useFlowPickStore.getState().picks.p;
beforeEach(() => useFlowPickStore.setState({ picks: {} }));

describe("choosing for a flow", () => {
  it("takes all of a line in, completes it, and takes it out when all of it is in", () => {
    start("p", { edges: ["a"] });
    toggle("p", { edges: ["a", "b"] });
    expect(picks()?.edges).toEqual(["a", "b"]);
    toggle("p", { edges: ["c"], nodes: ["n"] });
    toggle("p", { edges: ["a", "b"] });
    expect(picks()).toEqual({ edges: ["c"], nodes: ["n"] });
    toggle("p", { nodes: ["n"] });
    expect(picks()).toEqual({ edges: ["c"], nodes: [] });
  });

  it("keeps what is chosen when it is started again, until it ends", () => {
    toggle("p", { nodes: ["n"] });
    start("p");
    expect(picks()?.nodes).toEqual(["n"]);
    stop("p");
    expect(picks()).toBeUndefined();
  });
});
