import { describe, expect, it } from 'bun:test';
import { diffRenders, MemoryStore } from '@genara-io/engine';
import { findOpenMethods } from '../src/open-methods';
import { syncFolder } from '../src/sync-folder';

const SERVICE = 'services/shop/src/orders/orders.service.ts';
const klass = (...methods: string[]): string => `@Injectable()\nexport class OrdersService {\n  constructor(private readonly shopPrisma: ShopPrismaService) {}\n\n${methods.map((method) => `  ${method}\n`).join('\n')}}\n`;
const LIST = 'async listOrders(\n    query: Filter = {},\n  ): Promise<Order[]> {\n    return this.shopPrisma.orders.findMany();\n  }';
const DROP = 'async deleteOrder(id: string): Promise<void> {\n    await this.shopPrisma.orders.delete({ where: { id } });\n  }';
const find = (path: string, after: string, before?: string, own: string | null = null, now = after) => findOpenMethods([{ path, after, now, own, ...(before === undefined ? {} : { before }) }]);

describe('findOpenMethods', () => {
  it('names the new methods of a NestJS service without logic, not the finished ones of genara/prisma', () => {
    const source = klass(LIST, DROP, 'async payOrder(\n    id: string,\n    body: Payment,\n  ): Promise<Order> {}', 'async closeDay(): Promise<void> {\n    await this.mail.sendReport();\n  }');
    expect(find(SERVICE, source)).toEqual([{ path: SERVICE, added: ['payOrder', 'closeDay'], changed: [] }]);
    expect(find('services/shop/src/shop.service.ts', source)).toHaveLength(1);
    for (const path of ['services/shop/src/prisma.service.ts', 'services/shop/src/shop.prisma.service.ts', 'services/shop/src/orders/orders.controller.ts', 'docs/orders.service.ts']) expect(find(path, source)).toEqual([]);
  });

  it('leaves out a client that starts and stops with the app', () => {
    expect(find('services/shop/src/kafka.service.ts', klass('async onModuleDestroy(): Promise<void> {}', 'on(topic: string): void {}'))).toEqual([]);
  });

  it('names an event handler only while it does nothing', () => {
    expect(find('services/shop/src/kafka/kafka-handlers.ts', klass('async paid(event: Paid): Promise<void> {\n    await this.orders.close(event);\n  }', 'async lost(): Promise<void> {}'))[0]?.added).toEqual(['lost']);
    expect(find('services/shop/app/consumers.py', 'async def handle_paid(\n    payload: Paid,\n) -> None:\n    """Receives paid."""\n    await orders.close(payload)\n\n\nasync def handle_lost(payload: Lost) -> None:\n    """Receives lost."""\n')[0]?.added).toEqual(['handle_lost']);
    expect(find('services/shop/internal/api/nats_handlers.go', 'func (h *Handler) onPaid() {\n}\n\nfunc (h *Handler) OnPaid(ctx context.Context) {\n\th.Close(ctx)\n}\n\nfunc (h *Handler) OnLost(ctx context.Context) {\n}\n')[0]?.added).toEqual(['OnLost']);
    expect(find('services/shop/src/main/java/app/shop/nats/NatsHandlers.java', 'public class NatsHandlers {\n  void onPaid(Paid payload) {\n    orders.close(payload);\n  }\n\n  void onLost(Lost payload) {\n  }\n}\n')[0]?.added).toEqual(['onLost']);
  });

  it('reads the routes and functions of the other frameworks', () => {
    expect(find('services/shop/app/routes.py', '@router.get("/orders")\nasync def list_orders(\n    query: Annotated[Filter, Query()],\n) -> list[Order]:\n    """Serves GET /orders."""\n\n\ndef _help() -> None:\n    pass\n')[0]?.added).toEqual(['list_orders']);
    expect(find('services/shop/app/functions.py', 'class Functions:\n    def __init__(self) -> None:\n        self.a = 1\n\n    async def quote(self) -> int:\n        """Quotes."""\n')[0]?.added).toEqual(['quote']);
    expect(find('services/shop/internal/api/handlers.go', 'func (h *Handler) ListOrders(c *gin.Context) {\n\tvar query Filter\n}\n\nfunc help() {\n}\n')[0]?.added).toEqual(['ListOrders']);
    expect(find('services/shop/src/main/java/app/shop/web/ShopController.java', 'public class ShopController {\n  public ShopController(Clients clients) {\n    this.clients = clients;\n  }\n\n  @GetMapping("/orders")\n  public List<Order> listOrders(@Valid @ModelAttribute Filter query) {\n  }\n}\n')[0]?.added).toEqual(['listOrders']);
  });

  it('does not take a return null that came with the render for a change of the model', () => {
    const path = 'services/shop/src/main/java/app/shop/web/ShopController.java';
    const build = (body: string, taken = ''): string => `public class ShopController {\n  public Order getOrder(${taken}) {\n${body}  }\n}\n`;
    const [old, written, answered] = [build(''), build('    return store.find();\n'), build('    return null;\n')];
    expect(find(path, answered, old, written, written)).toEqual([]);
    expect(find(path, build('    return null;\n', 'String id'), old, written, written)[0]?.changed).toEqual(['getOrder']);
    expect(find(path, answered)[0]?.added).toEqual(['getOrder']);
  });

  it('names a method the model changed only where somebody had written it', () => {
    const before = klass('async payOrder(id: string): Promise<Order> {}', LIST);
    const after = klass('async payOrder(\n    id: string,\n    body: Payment,\n  ): Promise<Order> {}', LIST.replace('findMany()', 'findMany({ take: 5 })'));
    const own = klass('async payOrder(id: string): Promise<Order> {\n    return this.pay(id);\n  }', LIST);
    expect(find(SERVICE, after, before, own, klass('async payOrder(id: string, body: Payment): Promise<Order> {\n    return this.pay(id);\n  }', LIST))).toEqual([{ path: SERVICE, added: [], changed: ['payOrder'] }]);
    expect(find(SERVICE, after, before, before)).toEqual([]);
    // Another format is no change, and a method removed by hand is none to look at.
    expect(find(SERVICE, before.replace('(id: string)', '(\n    id: string)'), before, own)).toEqual([]);
    expect(find(SERVICE, after, before, klass(LIST), klass(LIST))).toEqual([]);
  });

  it('comes with the result of a sync', async () => {
    const store = new MemoryStore();
    const [before, after] = [klass(LIST), klass(LIST, 'async payOrder(id: string): Promise<Order> {}')];
    const sync = (from: Map<string, string>, to: string) => syncFolder({ root: '/p', store, format: false, requestSync: async () => ({ spec: {}, changeSet: diffRenders(from, new Map([[SERVICE, to]])), previous: Object.fromEntries(from) }) });
    expect((await sync(new Map(), before)).methods).toEqual([]);
    expect((await sync(new Map([[SERVICE, before]]), after)).methods).toEqual([{ path: SERVICE, added: ['payOrder'], changed: [] }]);
  });
});
