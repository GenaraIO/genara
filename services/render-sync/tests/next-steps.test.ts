import { expect, test } from 'bun:test';
import { listNextSteps } from '../src/run';

test('a pull that wrote the class of a service says where the logic goes (benchmark)', () => {
  const files = ['services/shop/README.md', 'services/shop/src/shop.service.ts', 'services/shop/src/shop.prisma.service.ts', 'services/shop/src/dto/order.dto.ts'];
  expect(listNextSteps(files)).toEqual(['next: write the logic in services/shop/src/shop.service.ts; services/shop/README.md says what is generated and how to build, run and test']);
  expect(listNextSteps(['services/shop/src/shop.service.ts'])).toEqual(['next: write the logic in services/shop/src/shop.service.ts']);
  expect(listNextSteps(['services/shop/src/shop.controller.ts'])).toEqual([]);
  expect(listNextSteps(['services/shop/src/prisma.service.ts'])).toEqual([]);
  expect(listNextSteps(['services/shop/README.md', 'services/shop/src/carts/carts.service.ts', 'services/shop/src/orders/orders.service.ts'])).toEqual([
    'next: write the logic in the 2 files services/shop/src/*/*.service.ts; services/shop/README.md says what is generated and how to build, run and test',
  ]);
});
