import { describe, expect, test } from 'bun:test';
import { diffRenders, MemoryStore } from '@genara-io/engine';
import { applyDiff } from '../src/apply';

const PATH = 'services/shop/src/main/java/app/shop/web/ShopController.java';
type Bodies = Partial<Record<'getOrder' | 'listOrders' | 'dropOrder', string[]>>;

const HEADS = { getOrder: 'public Order getOrder(@PathVariable("id") String id) {', listOrders: 'public List<Order> listOrders() {', dropOrder: 'public void dropOrder(@PathVariable("id") String id) {' };
const build = (bodies: Bodies, heads: Partial<typeof HEADS> = {}): string =>
  `public class ShopController {\n${Object.entries({ ...HEADS, ...heads }).map(([name, head]) => `  @Route\n  ${head}\n${(bodies[name as keyof Bodies] ?? []).map((line) => `    ${line}\n`).join('')}  }\n`).join('\n')}}\n`;

const NULL = 'return null;';
const EMPTY = build({});
const ANSWERED = build({ getOrder: [NULL], listOrders: [NULL] });

function sync(before: string, own: string, after: string): { now: string; conflicts: number } {
  const store = new MemoryStore();
  store.write(PATH, own);
  const { conflicts } = applyDiff(store, diffRenders(new Map([[PATH, before]]), new Map([[PATH, after]])), new Map([[PATH, { before, after }]]));
  return { now: store.read(PATH)!, conflicts: conflicts.length };
}

describe('a Java render that newly ends its methods with return null', () => {
  test('gives the line to a method nobody wrote into, and leaves a written one alone', () => {
    const logic = ['var order = store.find(id);', '', 'return order;'];
    expect(sync(EMPTY, EMPTY, ANSWERED)).toEqual({ now: ANSWERED, conflicts: 0 });
    expect(sync(EMPTY, build({ getOrder: logic }), ANSWERED)).toEqual({ now: build({ getOrder: logic, listOrders: [NULL] }), conflicts: 0 });
    expect(sync(EMPTY, build({ getOrder: logic, listOrders: ['return store.all();'], dropOrder: ['store.drop(id);'] }), ANSWERED)).toEqual({ now: build({ getOrder: logic, listOrders: ['return store.all();'], dropOrder: ['store.drop(id);'] }), conflicts: 0 });
    expect(sync(EMPTY, build({ getOrder: [NULL] }), ANSWERED)).toEqual({ now: ANSWERED, conflicts: 0 });
  });

  test('takes a call or a parameter that came with it', () => {
    const own = build({ getOrder: ['return store.find(id);'] });
    expect(sync(EMPTY, own, build({ getOrder: ['audit.log(id);', NULL], listOrders: [NULL] }))).toEqual({ now: build({ getOrder: ['audit.log(id);', 'return store.find(id);'], listOrders: [NULL] }), conflicts: 0 });
    const heads = { getOrder: 'public Order getOrder(@PathVariable("id") String id, @Valid Filter query) {' };
    expect(sync(EMPTY, own, build({ getOrder: [NULL], listOrders: [NULL] }, heads))).toEqual({ now: build({ getOrder: ['return store.find(id);'], listOrders: [NULL] }, heads), conflicts: 0 });
  });

  test('keeps logic behind a call of the model, and later changes find their place', () => {
    const before = build({ getOrder: ['audit.log(id);'] });
    const own = build({ getOrder: ['audit.log(id);', 'return store.find(id);'] });
    const after = build({ getOrder: ['audit.log(id);', NULL], listOrders: [NULL] });
    const upgraded = build({ getOrder: ['audit.log(id);', 'return store.find(id);'], listOrders: [NULL] });
    expect(sync(before, own, after)).toEqual({ now: upgraded, conflicts: 0 });
    expect(sync(after, upgraded, build({ getOrder: ['audit.log(id);', 'stock.read(id);', NULL], listOrders: [NULL] }))).toEqual({ now: build({ getOrder: ['audit.log(id);', 'stock.read(id);', 'return store.find(id);'], listOrders: [NULL] }), conflicts: 0 });
  });
});
