import { expect, test } from 'bun:test';
import { listNextSteps } from '../src/run';

test('a pull names the methods to write and those the model changed, per file (benchmark)', () => {
  const orders = 'services/shop/src/orders/orders.service.ts';
  const carts = 'services/shop/src/carts/carts.service.ts';
  expect(listNextSteps([{ path: carts, added: ['createCart', 'payCart'], changed: [] }, { path: orders, added: ['closeDay'], changed: ['payOrder'] }], [carts, orders])).toEqual([
    'next: write the logic of the new methods',
    `  ${carts}: createCart, payCart`,
    `  ${orders}: closeDay`,
    'next: look at these methods, the model changed what they take, return or call',
    `  ${orders}: payOrder`,
  ]);
  expect(listNextSteps([], ['services/shop/package.json', orders])).toEqual([]);
  expect(listNextSteps([{ path: orders, added: ['closeDay'], changed: [] }], ['services/shop/package.json', orders])).toEqual([
    'next: write the logic of the new methods',
    `  ${orders}: closeDay`,
    'services/shop/package.json has the commands to build, run and test',
  ]);
});
