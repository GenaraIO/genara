import { expect, test } from "bun:test";
import { walk, type Visit } from "./connectionTrailStore";

const go = (trail: readonly Visit[], ...steps: [string, string[]][]) => steps.reduce((now, [id, above]) => walk(now, id, above), trail);
const ids = (trail: readonly Visit[]) => trail.map((visit) => visit.id);

const WHOLE: [string, string[]] = ["", []];
const SHOP: [string, string[]] = ["shop", [""]];
const ORDERS: [string, string[]] = ["orders", ["", "shop"]];
const PLACED: [string, string[]] = ["event:placed", [""]];
const MAIL: [string, string[]] = ["mail", [""]];

test("every step leads back to the picture it was made from, not to the one above", () => {
  const trail = go([], WHOLE, SHOP, ORDERS, PLACED, MAIL);
  expect(ids(trail)).toEqual(["", "shop", "orders", "event:placed", "mail"]);
  expect(ids(go(trail, PLACED))).toEqual(["", "shop", "orders", "event:placed"]);
  expect(ids(go(trail, PLACED, ORDERS))).toEqual(["", "shop", "orders"]);
  expect(walk(trail, "mail", [""])).toBe(trail);
});

test("a step up the path leaves what was below it, also when it was never open", () => {
  expect(ids(go([], WHOLE, SHOP, ORDERS, WHOLE))).toEqual([""]);
  expect(ids(go([], ORDERS, SHOP))).toEqual(["shop"]);
});

test("what comes back is the visit as it was left", () => {
  const [whole] = go([], WHOLE);
  const left: Visit = { ...whole!, view: { viewport: { x: 1, y: 2, zoom: 0.5 }, line: "a~b" } };
  expect(go([left], SHOP, WHOLE)).toEqual([left]);
});
