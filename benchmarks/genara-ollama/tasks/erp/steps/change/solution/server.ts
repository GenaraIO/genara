// Reference server of the task erp: everything in memory, the rules of TASK.md. V2 adds those of CHANGE.md, V3 of CHANGE-2.md, V4 of CHANGE-3.md.
const LEVEL = 2;
const [V2, V3, V4] = [LEVEL >= 2, LEVEL >= 3, LEVEL >= 4];
type Row = Record<string, any>;
class Refusal extends Error { constructor(readonly status: number) { super(String(status)); } }
const bad = (when: unknown): void => { if (when) throw new Refusal(400); };
const gone = (when: unknown): void => { if (when) throw new Refusal(404); };
const clash = (when: unknown): void => { if (when) throw new Refusal(409); };

const db: Record<string, Map<string, Row>> = {};
const table = (name: string): Map<string, Row> => (db[name] ??= new Map());
const rows = (name: string, keep: (row: Row) => unknown = () => true): Row[] => [...table(name).values()].filter(keep);
const has = (name: string, keep: (row: Row) => unknown): boolean => rows(name, keep).length > 0;
const find = (name: string, id: string): Row => { const row = table(name).get(id); gone(!row); return row!; };
const insert = (name: string, row: Row): Row => { const full = { id: crypto.randomUUID(), ...row }; table(name).set(full.id, full); return full; };
const sum = (list: Row[], pick: (row: Row) => number): number => list.reduce((total, row) => total + pick(row), 0);
const by = (...keys: ((row: Row) => string | number)[]) => (left: Row, right: Row): number => {
  for (const key of keys) { const [a, b] = [key(left), key(right)]; if (a !== b) return a < b ? -1 : 1; }
  return 0;
};

// Fields: `is` checks a value of a body, `read` turns the text of a query into one.
type Field = { is: (value: any) => boolean; read?: (text: string) => any; ref?: string; opt?: boolean; def?: any; nul?: boolean; fixed?: boolean };
const isInt = (min: number, max = Number.MAX_SAFE_INTEGER) => (value: any): boolean => Number.isSafeInteger(value) && value >= min && value <= max;
const int = (min: number, max?: number): Field => ({ is: isInt(min, max), read: (text) => (/^-?\d+$/.test(text) ? Number(text) : NaN) });
const cents = int(0);
const str = (min: number, max = Infinity): Field => ({ is: (value) => typeof value === 'string' && value.length >= min && value.length <= max });
const text = str(1);
const like = (pattern: RegExp): Field => ({ is: (value) => typeof value === 'string' && pattern.test(value) });
const email = like(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const oneOf = (...values: string[]): Field => ({ is: (value) => values.includes(value) });
const bool: Field = { is: (value) => typeof value === 'boolean', read: (value) => (value === 'true' ? true : value === 'false' ? false : undefined) };
const isDay = (value: any): boolean => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
const date: Field = { is: isDay };
const instant: Field = { is: (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(value) && !Number.isNaN(Date.parse(value)) };
const id = (ref: string): Field => ({ ...text, ref });
const list = (fields: Fields): Field & { of: Fields } => ({ is: (value) => Array.isArray(value) && value.length > 0, of: fields });
const opt = (field: Field, def: any): Field => ({ ...field, opt: true, def });
const orNull = (field: Field): Field => ({ ...field, nul: true, opt: true, def: null });
const fixed = (field: Field): Field => ({ ...field, fixed: true });
type Fields = Record<string, Field>;

const readBody = (fields: Fields, body: any, partial = false): Row => {
  bad(typeof body !== 'object' || body === null || Array.isArray(body));
  for (const key of Object.keys(body)) bad(!fields[key] || (partial && fields[key].fixed));
  const out: Row = {};
  for (const [key, field] of Object.entries(fields)) {
    const value = body[key];
    if (value === undefined) { if (partial) continue; bad(!field.opt); out[key] = field.def; continue; }
    if (value === null) { bad(!field.nul); out[key] = null; continue; }
    bad(!field.is(value));
    out[key] = 'of' in field ? value.map((entry: any) => readBody((field as any).of, entry)) : value;
  }
  return out;
};
const checkIds = (fields: Fields, body: Row): void => {
  for (const [key, field] of Object.entries(fields)) {
    if (field.ref && body[key] != null) find(field.ref, body[key]);
    if ('of' in field) for (const entry of body[key] ?? []) checkIds((field as any).of, entry);
  }
};
const readQuery = (fields: Fields, query: URLSearchParams, required = false): Row => {
  const out: Row = {};
  for (const [key, field] of Object.entries(fields)) {
    const raw = query.get(key);
    if (raw === null) { bad(required && !field.opt); if (field.opt) out[key] = field.def; continue; }
    const value = field.read ? field.read(raw) : raw;
    bad(!field.is(value)); out[key] = value;
  }
  return out;
};
const repeats = (entries: Row[], key: (entry: Row) => string): boolean => new Set(entries.map(key)).size < entries.length;

type Request_ = { p: string[]; body: any; query: URLSearchParams };
const routes: { method: string; parts: string[]; run: (request: Request_) => [number, any?] }[] = [];
const route = (spec: string, run: (request: Request_) => [number, any?]): void => { const [method, path] = spec.split(' '); routes.push({ method: method!, parts: path!.split('/').slice(1), run }); };
const page = (query: URLSearchParams, filters: Fields, load: (filter: Row) => Row[]): [number, any] => {
  const { limit, offset, ...filter } = readQuery({ limit: opt(int(1, 100), 20), offset: opt(int(0), 0), ...filters }, query);
  const all = load(filter);
  return [200, { items: all.slice(offset, offset + limit), total: all.length }];
};
const equals = (row: Row, filter: Row): boolean => Object.entries(filter).every(([key, value]) => row[key] === value);

type Resource = {
  fields: Fields; unique?: string[][]; filters?: Fields; match?: (row: Row, filter: Row) => boolean; view?: (row: Row) => Row; order?: (left: Row, right: Row) => number;
  check?: (body: Row) => void; rule?: (next: Row, old?: Row) => void; start?: (body: Row) => Row; after?: (row: Row, body: Row) => void; blocked?: (row: Row) => boolean; drop?: (row: Row) => void; skip?: string;
};
const views: Record<string, (row: Row) => Row> = {};
const view = (name: string, row: Row): Row => views[name]!(row);
function resource(path: string, spec: Resource): void {
  const { fields, unique = [], filters = {}, skip = '' } = spec;
  views[path] = spec.view ?? ((row) => row);
  const conflicts = (next: Row, old?: Row): void => {
    for (const keys of unique) clash(has(path, (row) => row.id !== old?.id && keys.every((key) => row[key] === next[key])));
    spec.rule?.(next, old);
  };
  route(`POST /${path}`, ({ body }) => {
    const next = readBody(fields, body); spec.check?.(next); checkIds(fields, next); conflicts(next);
    const row = insert(path, { ...next, ...spec.start?.(next) }); spec.after?.(row, next);
    return [201, view(path, row)];
  });
  route(`GET /${path}`, ({ query }) => page(query, filters, (filter) => {
    const kept = rows(path).map((row) => view(path, row)).filter((row) => (spec.match ? spec.match(row, filter) : equals(row, filter)));
    return spec.order ? kept.sort(spec.order) : kept;
  }));
  route(`GET /${path}/:id`, ({ p }) => [200, view(path, find(path, p[0]!))]);
  if (!skip.includes('PATCH')) route(`PATCH /${path}/:id`, ({ p, body }) => {
    const part = readBody(fields, body, true); const old = table(path).get(p[0]!);
    if (old) spec.check?.({ ...old, ...part });
    find(path, p[0]!); checkIds(fields, part); conflicts({ ...old!, ...part }, old);
    Object.assign(old!, part); spec.after?.(old!, part);
    return [200, view(path, old!)];
  });
  if (!skip.includes('DELETE')) route(`DELETE /${path}/:id`, ({ p }) => {
    const row = find(path, p[0]!); clash(spec.blocked?.(row)); spec.drop?.(row); table(path).delete(row.id);
    return [204];
  });
}
const wipe = (name: string, keep: (row: Row) => unknown): void => { for (const row of rows(name, keep)) table(name).delete(row.id); };
/** POST /things/:id/<verb>: checks the body, then the ids, then runs. */
const action = (path: string, verb: string, fields: Fields, run: (row: Row, body: Row) => void, status = 200, answer?: (row: Row, body: Row) => any): void =>
  route(`POST /${path}/:id/${verb}`, ({ p, body }) => {
    const input = readBody(fields, body ?? {}); const row = find(path, p[0]!); checkIds(fields, input);
    let made: any; made = run(row, input);
    return [status, answer ? answer(row, made) : view(path, row)];
  });
const move = (path: string, verb: string, from: string[], to: string, rule?: (row: Row) => void): void => action(path, verb, {}, (row) => { clash(!from.includes(row.status)); rule?.(row); row.status = to; });

// Dates
const DAY = 86_400_000;
const addDays = (day: string, days: number): string => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const addMonths = (day: string, months: number): string => {
  const [year, month, dom] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + months, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(dom, last.getUTCDate()))).toISOString().slice(0, 10);
};
const now = (): string => new Date().toISOString();

// Organisation
resource('branches', { fields: { code: like(/^[A-Z0-9]{2,6}$/), name: text, city: text }, unique: [['code']], blocked: (row) => has('departments', (d) => d.branchId === row.id) || has('warehouses', (w) => w.branchId === row.id) });
resource('departments', { fields: { branchId: id('branches'), name: text }, unique: [['branchId', 'name']], filters: { branchId: text }, blocked: (row) => has('employees', (e) => e.departmentId === row.id) });
resource('employees', {
  fields: { departmentId: id('departments'), name: text, email, role: oneOf('clerk', 'manager', 'technician', 'driver'), hourlyRate: cents, active: opt(bool, true), ...(V2 ? { approvalLimit: opt(cents, 0) } : {}) },
  unique: [['email']], filters: { departmentId: text, role: oneOf('clerk', 'manager', 'technician', 'driver') },
  blocked: (row) => ['absences', 'activities', 'time-entries', 'comments'].some((name) => has(name, (r) => r.employeeId === row.id)) || ['tasks', 'support-tickets'].some((name) => has(name, (r) => r.assigneeId === row.id)) || has('purchase-orders', (o) => o.approvedById === row.id),
  drop: (row) => wipe('levels', (level) => level.employeeId === row.id),
});
resource('skills', { fields: { name: text }, unique: [['name']], blocked: (row) => has('levels', (level) => level.skillId === row.id) });
const viewLevel = (level: Row): Row => ({ skillId: level.skillId, name: find('skills', level.skillId).name, level: level.level });
route('PUT /employees/:id/skills/:skillId', ({ p, body }) => {
  const { level } = readBody({ level: int(1, 5) }, body); find('employees', p[0]!); find('skills', p[1]!);
  const row = rows('levels', (l) => l.employeeId === p[0] && l.skillId === p[1])[0] ?? insert('levels', { employeeId: p[0], skillId: p[1] });
  row.level = level; return [200, viewLevel(row)];
});
route('GET /employees/:id/skills', ({ p }) => { find('employees', p[0]!); return [200, rows('levels', (l) => l.employeeId === p[0]).map(viewLevel).sort(by((l) => l.name))]; });
route('DELETE /employees/:id/skills/:skillId', ({ p }) => { const row = rows('levels', (l) => l.employeeId === p[0] && l.skillId === p[1])[0]; gone(!row); table('levels').delete(row!.id); return [204]; });
resource('absences', {
  fields: { employeeId: id('employees'), kind: oneOf('vacation', 'sick', 'training'), from: date, to: date }, filters: { employeeId: text, status: oneOf('requested', 'approved', 'rejected') }, skip: 'PATCH',
  check: (body) => bad(body.to < body.from), rule: (next) => clash(has('absences', (a) => a.employeeId === next.employeeId && a.status !== 'rejected' && a.from <= next.to && a.to >= next.from)),
  start: (body) => ({ status: body.kind === 'sick' ? 'approved' : 'requested' }), view: (row) => ({ ...row, days: (Date.parse(row.to) - Date.parse(row.from)) / DAY + 1 }), blocked: (row) => row.status === 'approved',
});
move('absences', 'approve', ['requested'], 'approved');
move('absences', 'reject', ['requested'], 'rejected');

// Catalog
const above = (category: Row): Row[] => (category.parentId ? [...above(find('categories', category.parentId)), category] : [category]);
resource('categories', {
  fields: { name: text, parentId: orNull(id('categories')) }, unique: [['parentId', 'name']], view: (row) => ({ ...row, path: above(row).map((c) => c.name).join(' / ') }),
  rule: (next, old) => clash(old && next.parentId && above(find('categories', next.parentId)).some((c) => c.id === old.id)),
  blocked: (row) => has('categories', (c) => c.parentId === row.id) || has('products', (p) => p.categoryId === row.id),
});
route('GET /categories/:id/products', ({ p }) => { find('categories', p[0]!); return [200, rows('products', (r) => above(find('categories', r.categoryId)).some((c) => c.id === p[0])).map((r) => view('products', r)).sort(by((r) => r.sku))]; });
resource('units', { fields: { code: like(/^[a-z]{1,5}$/), name: text }, unique: [['code']], blocked: (row) => has('products', (p) => p.unitId === row.id) });
resource('tax-rates', { fields: { name: text, percent: int(0, 100) }, unique: [['name']], blocked: (row) => has('products', (p) => p.taxRateId === row.id) });
const PRODUCT_STATUS = oneOf('active', 'phase_out', 'discontinued');
const contains = (query: string, ...values: string[]): boolean => values.some((value) => value.toLowerCase().includes(query.toLowerCase()));
const matchQ = (...keys: string[]) => (row: Row, { q, ...filter }: Row): boolean => equals(row, filter) && (q === undefined || contains(q, ...keys.map((key) => row[key])));
const isDiscontinued = (product: Row): boolean => (V2 ? product.status === 'discontinued' : product.discontinued);
resource('products', {
  fields: { sku: like(/^[A-Z0-9-]{3,20}$/), name: text, categoryId: id('categories'), unitId: id('units'), taxRateId: id('tax-rates'), price: cents, minStock: opt(int(0), 0), ...(V2 ? { status: opt(PRODUCT_STATUS, 'active') } : { discontinued: opt(bool, false) }) },
  unique: [['sku']], filters: { categoryId: text, ...(V2 ? { status: PRODUCT_STATUS } : { discontinued: bool }), q: str(0) }, match: matchQ('name', 'sku'),
  rule: (next, old) => clash(V2 && old && next.status === 'discontinued' && old.status !== 'discontinued' && stockOf({ productId: old.id }) > 0),
  view: (row) => { const [stock, reserved] = [stockOf({ productId: row.id }), reservedOf(row.id)]; return { ...row, stock, reserved, available: stock - reserved }; },
  blocked: (row) => ['prices', 'offers', 'stock-movements', 'equipment', 'batches', 'agreements', 'targets'].some((name) => has(name, (r) => r.productId === row.id)) || ['purchase-orders', 'quotes', 'sales-orders'].some((name) => has(name, (r) => r.lines.some((l: Row) => l.productId === row.id))),
});
resource('price-lists', {
  fields: { name: text, validFrom: date, validTo: orNull(date) }, unique: [['name']], check: (body) => bad(body.validTo && body.validTo < body.validFrom),
  blocked: (row) => has('customer-groups', (g) => g.priceListId === row.id), drop: (row) => wipe('prices', (price) => price.priceListId === row.id),
});
const viewPrice = (row: Row): Row => ({ productId: row.productId, price: row.price });
const skuOf = (row: Row): string => find('products', row.productId).sku;
route('PUT /price-lists/:id/prices/:productId', ({ p, body }) => {
  const { price } = readBody({ price: cents }, body); find('price-lists', p[0]!); find('products', p[1]!);
  const row = rows('prices', (r) => r.priceListId === p[0] && r.productId === p[1])[0] ?? insert('prices', { priceListId: p[0], productId: p[1] });
  row.price = price; return [200, viewPrice(row)];
});
route('GET /price-lists/:id/prices', ({ p }) => { find('price-lists', p[0]!); return [200, rows('prices', (r) => r.priceListId === p[0]).sort(by(skuOf)).map(viewPrice)]; });
route('DELETE /price-lists/:id/prices/:productId', ({ p }) => { const row = rows('prices', (r) => r.priceListId === p[0] && r.productId === p[1])[0]; gone(!row); table('prices').delete(row!.id); return [204]; });

// Customers
resource('customer-groups', { fields: { name: text, discountPercent: int(0, 100), priceListId: orNull(id('price-lists')) }, unique: [['name']], blocked: (row) => has('customers', (c) => c.groupId === row.id) });
const invoicesOf = (customerId: string): Row[] => rows('invoices', (i) => i.customerId === customerId).map((i) => view('invoices', i));
const balanceOf = (customerId: string): number => sum(invoicesOf(customerId), (i) => i.open);
resource('customers', {
  fields: { name: text, email, groupId: orNull(id('customer-groups')), creditLimit: cents, blocked: opt(bool, false), ...(V3 ? { paymentDays: opt(int(0, 365), 30) } : {}) }, unique: [['email']], filters: { groupId: text, blocked: bool, q: str(0) }, match: matchQ('name', 'email'),
  view: (row) => ({ ...row, openBalance: balanceOf(row.id) }), blocked: (row) => ['quotes', 'sales-orders', 'projects', 'support-tickets', 'equipment'].some((name) => has(name, (r) => r.customerId === row.id)),
  drop: (row) => { for (const name of ['contacts', 'addresses', 'activities', 'agreements']) wipe(name, (r) => r.customerId === row.id); },
});
const priceFor = (customer: Row, product: Row, day: string): Row => {
  const group = customer.groupId ? find('customer-groups', customer.groupId) : undefined;
  const priceList = group?.priceListId ? find('price-lists', group.priceListId) : undefined;
  const valid = priceList && priceList.validFrom <= day && (priceList.validTo === null || day <= priceList.validTo);
  const entry = valid ? rows('prices', (r) => r.priceListId === priceList.id && r.productId === product.id)[0] : undefined;
  const agreed = rows('agreements', (a) => a.customerId === customer.id && a.productId === product.id && a.validFrom <= day && day <= (a.validTo ?? '9999-12-31'))[0];
  if (agreed) return { productId: product.id, base: agreed.price, discountPercent: 0, price: agreed.price, source: 'agreement' };
  const base = entry?.price ?? product.price; const discountPercent = group?.discountPercent ?? 0;
  return { productId: product.id, base, discountPercent, price: Math.floor((base * (100 - discountPercent)) / 100), source: entry ? 'list' : 'product' };
};
route('GET /customers/:id/price', ({ p, query }) => { const { productId, date: day } = readQuery({ productId: text, date }, query, true); return [200, priceFor(find('customers', p[0]!), find('products', productId), day)]; });
if (V4) resource('agreements', {
  fields: { customerId: fixed(id('customers')), productId: fixed(id('products')), price: cents, validFrom: date, validTo: orNull(date) }, filters: { customerId: text, productId: text }, check: (body) => bad(body.validTo && body.validTo < body.validFrom),
  rule: (next, old) => clash(has('agreements', (a) => a.id !== old?.id && a.customerId === next.customerId && a.productId === next.productId && a.validFrom <= (next.validTo ?? '9999-12-31') && next.validFrom <= (a.validTo ?? '9999-12-31'))),
});
resource('contacts', {
  fields: { customerId: fixed(id('customers')), name: text, email, phone: orNull(text), primary: opt(bool, false) }, filters: { customerId: text },
  after: (row, body) => { if (body.primary) for (const other of rows('contacts', (c) => c.customerId === row.customerId && c.id !== row.id)) other.primary = false; },
});
const KIND = oneOf('billing', 'shipping');
resource('addresses', {
  fields: { customerId: fixed(id('customers')), kind: KIND, street: text, zip: text, city: text, country: like(/^[A-Z]{2}$/) }, filters: { customerId: text, kind: KIND },
  rule: (next, old) => clash(next.kind === 'billing' && has('addresses', (a) => a.id !== old?.id && a.customerId === next.customerId && a.kind === 'billing')), blocked: (row) => has('sales-orders', (o) => o.shippingAddressId === row.id),
});
const SOURCE = oneOf('web', 'fair', 'referral');
resource('leads', {
  fields: { name: text, email, source: SOURCE }, filters: { status: oneOf('new', 'qualified', 'converted', 'lost'), source: SOURCE }, start: () => ({ status: 'new', customerId: null }),
  rule: (_next, old) => clash(old?.status === 'converted'), blocked: (row) => row.status === 'converted',
});
move('leads', 'qualify', ['new'], 'qualified');
move('leads', 'lose', ['new', 'qualified'], 'lost');
action('leads', 'convert', { creditLimit: cents }, (row, { creditLimit }) => {
  clash(row.status !== 'qualified' || has('customers', (c) => c.email === row.email));
  row.customerId = insert('customers', { name: row.name, email: row.email, groupId: null, creditLimit, blocked: false, ...(V3 ? { paymentDays: 30 } : {}) }).id; row.status = 'converted';
});
resource('activities', {
  fields: { customerId: id('customers'), employeeId: id('employees'), kind: oneOf('call', 'mail', 'visit'), note: str(1, 500), date }, filters: { customerId: text, employeeId: text }, skip: 'PATCH',
  order: (left, right) => (left.date === right.date ? 0 : left.date < right.date ? 1 : -1),
});

// Purchasing
resource('suppliers', { fields: { name: text, email, leadDays: int(0, 365) }, unique: [['name']], blocked: (row) => ['offers', 'purchase-orders'].some((name) => has(name, (r) => r.supplierId === row.id)) });
resource('offers', { fields: { supplierId: fixed(id('suppliers')), productId: fixed(id('products')), price: cents, minQuantity: opt(int(1), 1) }, unique: [['supplierId', 'productId']], filters: { supplierId: text, productId: text } });
route('GET /products/:id/best-offer', ({ p, query }) => {
  const { quantity } = readQuery({ quantity: int(1) }, query, true); find('products', p[0]!);
  const best = rows('offers', (o) => o.productId === p[0] && o.minQuantity <= quantity).sort(by((o) => o.price, (o) => find('suppliers', o.supplierId).leadDays))[0];
  gone(!best); return [200, best];
});
resource('purchase-orders', {
  fields: { supplierId: id('suppliers'), warehouseId: id('warehouses'), lines: list({ productId: id('products'), quantity: int(1), price: cents }) }, filters: { supplierId: text, status: oneOf('draft', 'ordered', 'received', 'cancelled', ...(V2 ? ['approved'] : [])) }, skip: 'PATCH DELETE',
  check: (body) => bad(repeats(body.lines, (l) => l.productId)),
  rule: (next) => clash(next.lines.some((l: Row) => !has('offers', (o) => o.supplierId === next.supplierId && o.productId === l.productId) || (V2 && find('products', l.productId).status !== 'active'))),
  start: (body) => ({ status: 'draft', ...(V2 ? { approvedById: null } : {}), lines: body.lines.map((l: Row) => ({ id: crypto.randomUUID(), ...l, received: 0 })) }), view: (row) => ({ ...row, total: sum(row.lines, (l) => l.quantity * l.price), ...(V3 ? { billed: billedOf(row.id) } : {}) }),
});
if (V2) action('purchase-orders', 'approve', { employeeId: id('employees') }, (row, { employeeId }) => {
  const employee = find('employees', employeeId); clash(row.status !== 'draft' || !employee.active || view('purchase-orders', row).total > employee.approvalLimit);
  row.status = 'approved'; row.approvedById = employeeId;
});
move('purchase-orders', 'order', [V2 ? 'approved' : 'draft'], 'ordered');
move('purchase-orders', 'cancel', ['draft', 'ordered', ...(V2 ? ['approved'] : [])], 'cancelled', (row) => clash(row.lines.some((l: Row) => l.received > 0) || has('supplier-invoices', (i) => i.purchaseOrderId === row.id)));
function billedOf(purchaseOrderId: string): number { return sum(rows('supplier-invoices', (i) => i.purchaseOrderId === purchaseOrderId), (i) => i.amount); }
if (V3) {
  resource('supplier-invoices', {
    fields: { purchaseOrderId: id('purchase-orders'), number: text, date, dueDate: date, amount: int(1) }, filters: { purchaseOrderId: text, supplierId: text, status: oneOf('open', 'paid') }, skip: 'PATCH',
    check: (body) => bad(body.dueDate < body.date), start: (body) => ({ supplierId: find('purchase-orders', body.purchaseOrderId).supplierId, status: 'open', paidOn: null }), blocked: (row) => row.status === 'paid',
    rule: (next) => { const order = view('purchase-orders', find('purchase-orders', next.purchaseOrderId)); clash(!['ordered', 'received'].includes(order.status) || order.billed + next.amount > order.total || has('supplier-invoices', (i) => i.supplierId === order.supplierId && i.number === next.number)); },
  });
  action('supplier-invoices', 'pay', { date }, (row, body) => { clash(row.status === 'paid'); row.status = 'paid'; row.paidOn = body.date; });
  route('GET /reports/payables', ({ query }) => {
    const { on } = readQuery({ on: date }, query, true); const owed = rows('supplier-invoices', (i) => i.status === 'open');
    const suppliers = rows('suppliers').map((s) => { const own = owed.filter((i) => i.supplierId === s.id); return { supplierId: s.id, name: s.name, open: sum(own, (i) => i.amount), overdue: sum(own.filter((i) => i.dueDate < on), (i) => i.amount) }; }).filter((s) => s.open > 0).sort(by((s) => s.name));
    return [200, { open: sum(suppliers, (s) => s.open), overdue: sum(suppliers, (s) => s.overdue), suppliers }];
  });
}
const batchField: Fields = V2 ? { batchId: id('batches') } : {};
const pickBatch = (row: Row): Row => (V2 ? { batchId: row.batchId } : {});
const checkBatch = (batchId: string, productId: string): void => clash(V2 && find('batches', batchId).productId !== productId);
route('POST /purchase-orders/:id/receipts', ({ p, body }) => {
  const input = readBody({ lineId: text, binId: id('bins'), quantity: int(1), ...batchField }, body); const order = find('purchase-orders', p[0]!); checkIds({ binId: id('bins'), ...batchField }, input);
  const line = order.lines.find((l: Row) => l.id === input.lineId); gone(!line);
  clash(order.status !== 'ordered' || input.quantity > line.quantity - line.received || find('bins', input.binId).warehouseId !== order.warehouseId); checkBatch(input.batchId, line.productId);
  book([{ binId: input.binId, productId: line.productId, ...pickBatch(input), quantity: input.quantity }], 'receipt');
  line.received += input.quantity; if (order.lines.every((l: Row) => l.received === l.quantity)) order.status = 'received';
  return [200, view('purchase-orders', order)];
});

// Warehouse
resource('warehouses', { fields: { branchId: id('branches'), name: text }, unique: [['branchId', 'name']], filters: { branchId: text }, blocked: (row) => ['bins', 'purchase-orders', 'sales-orders', 'stocktakes'].some((name) => has(name, (r) => r.warehouseId === row.id)), drop: (row) => wipe('targets', (t) => t.warehouseId === row.id) });
resource('bins', {
  fields: { warehouseId: fixed(id('warehouses')), code: text, capacity: int(1) }, unique: [['warehouseId', 'code']], filters: { warehouseId: text },
  view: (row) => { const used = stockOf({ binId: row.id }); return { ...row, used, free: row.capacity - used }; }, rule: (next, old) => clash(old && next.capacity < stockOf({ binId: old.id })), blocked: (row) => has('stock-movements', (m) => m.binId === row.id),
});
function stockOf(filter: Row, warehouseId?: string): number {
  return sum(rows('stock-movements', (m) => equals(m, filter) && (!warehouseId || find('bins', m.binId).warehouseId === warehouseId)), (m) => m.quantity);
}
function reservedOf(productId: string, warehouseId?: string): number {
  return sum(rows('sales-orders', (o) => o.status === 'confirmed' && (!warehouseId || o.warehouseId === warehouseId)), (o) => sum(o.lines, (l) => (l.productId === productId ? l.quantity - l.shipped : 0)));
}
/** Books all movements or none: the stock rules hold for the result. `release` is what the same request takes off `reserved`. */
function book(moves: Row[], reason: string, release: (productId: string, warehouseId: string) => number = () => 0): Row[] {
  const booked = moves.map((m) => insert('stock-movements', { ...m, reason, createdAt: now() }));
  const broken = booked.some((m) => {
    const bin = find('bins', m.binId);
    return stockOf({ binId: m.binId, productId: m.productId, ...pickBatch(m) }) < 0 || (moves.some((o) => o.binId === m.binId && o.quantity > 0) && stockOf({ binId: m.binId }) > bin.capacity)
      || (m.quantity < 0 && stockOf({ productId: m.productId }, bin.warehouseId) < reservedOf(m.productId, bin.warehouseId) - release(m.productId, bin.warehouseId));
  });
  if (broken) { for (const m of booked) table('stock-movements').delete(m.id); clash(true); }
  return booked;
}
route('POST /stock-movements', ({ body }) => {
  const fields: Fields = { binId: id('bins'), productId: id('products'), quantity: { is: (value) => Number.isSafeInteger(value) && value !== 0 }, reason: oneOf('adjustment', 'damage', 'found'), ...batchField };
  const { reason, ...input } = readBody(fields, body); checkIds(fields, input); checkBatch(input.batchId, input.productId);
  return [201, book([input], reason)[0]];
});
route('GET /stock-movements', ({ query }) => page(query, { binId: text, productId: text, reason: oneOf('adjustment', 'damage', 'found', 'receipt', 'shipment', 'transfer', 'return', 'stocktake'), ...(V2 ? { batchId: text } : {}) }, (filter) => rows('stock-movements', (m) => equals(m, filter))));
const stocked = (movements: Row[], keys: string[]): Row[] => {
  const groups = new Map<string, Row>();
  for (const m of movements) { const key = keys.map((k) => m[k]).join(); const group = groups.get(key) ?? { ...Object.fromEntries(keys.map((k) => [k, m[k]])), quantity: 0 }; group.quantity += m.quantity; groups.set(key, group); }
  return [...groups.values()].filter((g) => g.quantity > 0).sort(by(skuOf, (g) => (g.batchId ? find('batches', g.batchId).number : '')));
};
route('GET /bins/:id/stock', ({ p }) => { find('bins', p[0]!); return [200, stocked(rows('stock-movements', (m) => m.binId === p[0]), V2 ? ['productId', 'batchId'] : ['productId'])]; });
const stockIn = (warehouseId: string): Row[] => stocked(rows('stock-movements', (m) => find('bins', m.binId).warehouseId === warehouseId), ['productId']);
route('GET /warehouses/:id/stock', ({ p }) => { find('warehouses', p[0]!); return [200, stockIn(p[0]!).map((g) => { const reserved = reservedOf(g.productId, p[0]); return { ...g, reserved, available: g.quantity - reserved }; })]; });
route('POST /transfers', ({ body }) => {
  const fields: Fields = { productId: id('products'), fromBinId: id('bins'), toBinId: id('bins'), quantity: int(1), ...batchField }; const input = readBody(fields, body); checkIds(fields, input);
  clash(input.fromBinId === input.toBinId); checkBatch(input.batchId, input.productId); const goods = { productId: input.productId, ...pickBatch(input) };
  book([{ binId: input.fromBinId, ...goods, quantity: -input.quantity }, { binId: input.toBinId, ...goods, quantity: input.quantity }], 'transfer');
  return [201, insert('transfers', { ...input, createdAt: now() })];
});
route('GET /transfers/:id', ({ p }) => [200, find('transfers', p[0]!)]);
route('POST /stocktakes', ({ body }) => { const input = readBody({ warehouseId: text }, body); find('warehouses', input.warehouseId); clash(has('stocktakes', (s) => s.warehouseId === input.warehouseId && s.status === 'open')); return [201, insert('stocktakes', { ...input, status: 'open', counts: [] })]; });
route('GET /stocktakes/:id', ({ p }) => [200, find('stocktakes', p[0]!)]);
route('PUT /stocktakes/:id/counts', ({ p, body }) => {
  const fields: Fields = { binId: id('bins'), productId: id('products'), counted: int(0), ...batchField }; const { counted, ...place } = readBody(fields, body); const take = find('stocktakes', p[0]!); checkIds(fields, place);
  clash(take.status !== 'open' || find('bins', place.binId).warehouseId !== take.warehouseId); checkBatch(place.batchId, place.productId);
  const expected = stockOf(place); const count = { ...place, expected, counted, difference: counted - expected }; const old = take.counts.find((c: Row) => equals(c, place));
  if (old) Object.assign(old, count); else take.counts.push(count);
  return [200, take];
});
route('POST /stocktakes/:id/close', ({ p }) => {
  const take = find('stocktakes', p[0]!); clash(take.status !== 'open');
  book(take.counts.filter((c: Row) => c.difference !== 0).map((c: Row) => ({ binId: c.binId, productId: c.productId, ...pickBatch(c), quantity: c.difference })), 'stocktake'); take.status = 'closed'; return [200, take];
});
if (V4) {
  const viewTarget = ({ productId, minimum, target }: Row): Row => ({ productId, minimum, target }); const targetsOf = (warehouseId: string): Row[] => { find('warehouses', warehouseId); return rows('targets', (t) => t.warehouseId === warehouseId).sort(by(skuOf)); };
  route('PUT /warehouses/:id/targets/:productId', ({ p, body }) => {
    const input = readBody({ minimum: int(1), target: int(1) }, body); bad(input.target < input.minimum); find('warehouses', p[0]!); find('products', p[1]!);
    const row = rows('targets', (t) => t.warehouseId === p[0] && t.productId === p[1])[0] ?? insert('targets', { warehouseId: p[0], productId: p[1] }); return [200, viewTarget(Object.assign(row, input))];
  });
  route('GET /warehouses/:id/targets', ({ p }) => [200, targetsOf(p[0]!).map(viewTarget)]);
  route('DELETE /warehouses/:id/targets/:productId', ({ p }) => { const row = rows('targets', (t) => t.warehouseId === p[0] && t.productId === p[1])[0]; gone(!row); table('targets').delete(row!.id); return [204]; });
  route('GET /warehouses/:id/replenishment', ({ p }) => [200, targetsOf(p[0]!).filter((t) => find('products', t.productId).status === 'active').map((t) => {
    const available = stockOf({ productId: t.productId }, p[0]) - reservedOf(t.productId, p[0]); return { productId: t.productId, sku: skuOf(t), available, minimum: t.minimum, target: t.target, missing: t.target - available };
  }).filter((t) => t.available < t.minimum)]);
}
if (V2) resource('batches', {
  fields: { productId: fixed(id('products')), number: text, expiresOn: orNull(date) }, unique: [['productId', 'number']], filters: { productId: text }, view: (row) => ({ ...row, stock: stockOf({ batchId: row.id }) }),
  blocked: (row) => has('stock-movements', (m) => m.batchId === row.id) || has('stocktakes', (s) => s.counts.some((c: Row) => c.batchId === row.id)),
});

// Sales
const linesField = list({ productId: id('products'), quantity: int(1) });
const priceLines = (body: Row): Row[] => body.lines.map((l: Row) => ({ ...l, price: priceFor(find('customers', body.customerId), find('products', l.productId), body.date).price }));
const netOf = (row: Row): number => sum(row.lines, (l) => l.quantity * l.price);
resource('quotes', {
  fields: { customerId: id('customers'), date, validUntil: date, lines: linesField }, filters: { customerId: text, status: oneOf('open', 'accepted', 'declined') }, skip: 'PATCH DELETE',
  check: (body) => bad(body.validUntil < body.date || repeats(body.lines, (l) => l.productId)), rule: (next) => clash(V2 && next.lines.some((l: Row) => isDiscontinued(find('products', l.productId)))),
  start: (body) => ({ status: 'open', lines: priceLines(body) }), view: (row) => ({ ...row, net: netOf(row) }),
});
const checkOrder = (order: Row): void => {
  const address = find('addresses', order.shippingAddressId);
  clash(find('customers', order.customerId).blocked || address.customerId !== order.customerId || address.kind !== 'shipping' || order.lines.some((l: Row) => isDiscontinued(find('products', l.productId))));
};
const startOrder = (lines: Row[]): Row => ({ status: 'draft', lines: lines.map((l) => ({ id: crypto.randomUUID(), productId: l.productId, quantity: l.quantity, price: l.price, taxPercent: find('tax-rates', find('products', l.productId).taxRateId).percent, shipped: 0 })) });
resource('sales-orders', {
  fields: { customerId: id('customers'), warehouseId: id('warehouses'), shippingAddressId: id('addresses'), date, lines: linesField }, filters: { customerId: text, status: oneOf('draft', 'confirmed', 'shipped', 'cancelled') }, skip: 'PATCH DELETE',
  check: (body) => bad(repeats(body.lines, (l) => l.productId)), rule: checkOrder, start: (body) => ({ quoteId: null, ...startOrder(priceLines(body)) }),
  view: (row) => { const net = netOf(row); const tax = sum(row.lines, (l) => Math.floor((l.quantity * l.price * l.taxPercent) / 100)); return { ...row, net, tax, gross: net + tax }; },
});
action('quotes', 'accept', { date, warehouseId: id('warehouses'), shippingAddressId: id('addresses') }, (quote, input) => {
  clash(quote.status !== 'open' || input.date > quote.validUntil); checkOrder({ ...input, customerId: quote.customerId, lines: quote.lines });
  quote.status = 'accepted'; return insert('sales-orders', { customerId: quote.customerId, ...input, quoteId: quote.id, ...startOrder(quote.lines) }) as never;
}, 201, (_quote, order) => view('sales-orders', order));
move('quotes', 'decline', ['open'], 'declined');
const invoiced = (order: Row): boolean => has('invoices', (i) => i.orderId === order.id);
move('sales-orders', 'confirm', ['draft'], 'confirmed', (order) => {
  const customer = find('customers', order.customerId); clash(customer.blocked);
  for (const l of order.lines) clash(stockOf({ productId: l.productId }, order.warehouseId) - reservedOf(l.productId, order.warehouseId) < l.quantity);
  const waiting = rows('sales-orders', (o) => o.customerId === customer.id && ['confirmed', 'shipped'].includes(o.status) && !invoiced(o));
  clash(balanceOf(customer.id) + sum(waiting, (o) => view('sales-orders', o).gross) + view('sales-orders', order).gross > customer.creditLimit);
  clash(V2 && invoicesOf(customer.id).some((i) => i.status === 'open' && i.reminderLevel === 3));
});
move('sales-orders', 'cancel', ['draft', 'confirmed'], 'cancelled', (order) => clash(order.lines.some((l: Row) => l.shipped > 0)));
route('POST /shipments', ({ body }) => {
  const input = readBody({ orderId: text, lines: list({ orderLineId: text, binId: text, quantity: int(1), ...batchField }), ...(V2 ? { date } : {}), ...(V3 ? { carrierId: orNull(id('carriers')), trackingCode: orNull(text) } : {}) }, body);
  bad(V3 && input.trackingCode !== null && input.carrierId === null); bad(repeats(input.lines, (l) => `${l.orderLineId} ${l.binId} ${l.batchId}`)); const order = find('sales-orders', input.orderId); if (V3 && input.carrierId) find('carriers', input.carrierId);
  const lines: Row[] = input.lines.map((l: Row) => { const line = order.lines.find((o: Row) => o.id === l.orderLineId); gone(!line); find('bins', l.binId); if (V2) find('batches', l.batchId); return { orderLineId: l.orderLineId, productId: line.productId, binId: l.binId, ...pickBatch(l), quantity: l.quantity }; });
  clash(order.status !== 'confirmed'); const asked = (lineId: string): number => sum(lines.filter((l) => l.orderLineId === lineId), (l) => l.quantity);
  for (const line of order.lines) clash(asked(line.id) > line.quantity - line.shipped);
  for (const l of lines) { clash(find('bins', l.binId).warehouseId !== order.warehouseId); checkBatch(l.batchId, l.productId); clash(V2 && (find('batches', l.batchId).expiresOn ?? '9999-12-31') < input.date); }
  book(lines.map((l) => ({ binId: l.binId, productId: l.productId, ...pickBatch(l), quantity: -l.quantity })), 'shipment', (productId) => sum(lines.filter((l) => l.productId === productId), (l) => l.quantity));
  for (const line of order.lines) line.shipped += asked(line.id);
  if (order.lines.every((l: Row) => l.shipped === l.quantity)) order.status = 'shipped';
  return [201, insert('shipments', { orderId: order.id, createdAt: now(), ...(V2 ? { date: input.date } : {}), ...(V3 ? { carrierId: input.carrierId, trackingCode: input.trackingCode, deliveredOn: null } : {}), lines })];
});
route('GET /shipments', ({ query }) => page(query, { orderId: text, ...(V3 ? { carrierId: text } : {}) }, (filter) => rows('shipments', (s) => equals(s, filter))));
route('GET /shipments/:id', ({ p }) => [200, find('shipments', p[0]!)]);
if (V3) {
  resource('carriers', { fields: { name: text, maxDays: int(1, 60) }, unique: [['name']], blocked: (row) => has('shipments', (s) => s.carrierId === row.id) });
  route('POST /shipments/:id/deliver', ({ p, body }) => {
    const input = readBody({ date }, body); const row = find('shipments', p[0]!); clash(row.deliveredOn || input.date < row.date); row.deliveredOn = input.date; return [200, row];
  });
  route('GET /reports/late-deliveries', ({ query }) => {
    const { on } = readQuery({ on: date }, query, true);
    return [200, rows('shipments', (s) => s.carrierId && !s.deliveredOn).map((s) => { const carrier = find('carriers', s.carrierId); return { shipmentId: s.id, orderId: s.orderId, carrier: carrier.name, dueOn: addDays(s.date, carrier.maxDays) }; }).filter((s) => s.dueOn < on).sort(by((s) => s.dueOn, (s) => s.carrier))];
  });
}
const CONDITION = oneOf('good', 'damaged');
if (V4) route('GET /returns', ({ query }) => page(query, { shipmentId: text, condition: CONDITION }, (filter) => rows('returns', (r) => equals(r, filter))));
route('POST /returns', ({ body }) => {
  const fields: Fields = { shipmentId: id('shipments'), productId: id('products'), binId: id('bins'), quantity: int(1), reason: text, ...batchField, ...(V4 ? { condition: opt(CONDITION, 'good') } : {}) }; const input = readBody(fields, body); checkIds(fields, input); checkBatch(input.batchId, input.productId);
  const same = { productId: input.productId, ...pickBatch(input) }; const held = sum(find('shipments', input.shipmentId).lines.filter((l: Row) => equals(l, same)), (l) => l.quantity);
  clash(input.quantity > held - sum(rows('returns', (r) => equals(r, { ...same, shipmentId: input.shipmentId })), (r) => r.quantity));
  if (input.condition !== 'damaged') book([{ binId: input.binId, ...same, quantity: input.quantity }], 'return'); return [201, insert('returns', input)];
});
route('GET /returns/:id', ({ p }) => [200, find('returns', p[0]!)]);

// Invoicing
const counters = new Map<string, number>();
resource('invoices', {
  fields: { orderId: id('sales-orders'), date, dueDate: V3 ? opt(date, undefined) : date }, filters: { customerId: text, status: oneOf('open', 'paid'), overdueOn: date }, skip: 'PATCH DELETE', check: (body) => bad(body.dueDate < body.date),
  rule: (next) => { const order = find('sales-orders', next.orderId); clash(order.status !== 'shipped' || invoiced(order)); },
  start: (body) => { const order = view('sales-orders', find('sales-orders', body.orderId)); const year = body.date.slice(0, 4); const n = (counters.get(year) ?? 0) + 1; counters.set(year, n); return { dueDate: body.dueDate ?? addDays(body.date, find('customers', order.customerId).paymentDays), number: `INV-${year}-${String(n).padStart(4, '0')}`, customerId: order.customerId, net: order.net, tax: order.tax, gross: order.gross }; },
  view: (row) => {
    const [paid, credited] = ['payments', 'credit-notes'].map((name) => sum(rows(name, (r) => r.invoiceId === row.id), (r) => r.amount)) as [number, number];
    const reminders = rows('reminders', (r) => r.invoiceId === row.id); const fees = sum(reminders, (r) => r.fee); const open = row.gross + fees - paid - credited;
    return { ...row, paid, credited, ...(V2 ? { fees, reminderLevel: reminders.length } : {}), open, status: open === 0 ? 'paid' : 'open' };
  },
  match: (row, { overdueOn, ...filter }) => equals(row, filter) && (!overdueOn || (row.status === 'open' && row.dueDate < overdueOn)),
});
const belowOpen = (next: Row): void => clash(next.amount > view('invoices', find('invoices', next.invoiceId)).open);
resource('payments', { fields: { invoiceId: id('invoices'), amount: int(1), date, method: oneOf('cash', 'transfer', 'card') }, filters: { invoiceId: text }, skip: 'PATCH', rule: belowOpen });
resource('credit-notes', { fields: { invoiceId: id('invoices'), amount: int(1), reason: text }, filters: { invoiceId: text }, skip: 'PATCH DELETE', rule: belowOpen });
if (V2) {
  action('invoices', 'reminders', { date }, (row, body) => {
    const invoice = view('invoices', row); const last = rows('reminders', (r) => r.invoiceId === row.id).at(-1);
    clash(invoice.status === 'paid' || invoice.dueDate >= body.date || invoice.reminderLevel === 3 || (last && addDays(last.date, 7) > body.date));
    return insert('reminders', { invoiceId: row.id, level: invoice.reminderLevel + 1, date: body.date, fee: [0, 500, 1000][invoice.reminderLevel] }) as never;
  }, 201, (_row, reminder) => reminder);
  route('GET /invoices/:id/reminders', ({ p }) => { find('invoices', p[0]!); return [200, rows('reminders', (r) => r.invoiceId === p[0])]; });
}

if (V3) route('GET /customers/:id/statement', ({ p, query }) => {
  const { from, to } = range(query); find('customers', p[0]!); const own = (name: string): Row[] => rows(name, (r) => find('invoices', r.invoiceId).customerId === p[0]);
  const all = [
    ...rows('invoices', (i) => i.customerId === p[0]).map((i) => ({ kind: 'invoice', id: i.id, date: i.date, amount: i.gross })),
    ...own('reminders').filter((r) => r.fee > 0).map((r) => ({ kind: 'reminder', id: r.id, date: r.date, amount: r.fee })),
    ...own('payments').map((r) => ({ kind: 'payment', id: r.id, date: r.date, amount: -r.amount })),
  ].sort(by((e) => e.date));
  const [entries, opening] = [all.filter((e) => e.date >= from && e.date <= to), sum(all.filter((e) => e.date < from), (e) => e.amount)];
  return [200, { opening, entries, closing: opening + sum(entries, (e) => e.amount) }];
});

// Projects
const PROJECT_STATUS = oneOf('active', 'on_hold', 'closed');
resource('projects', {
  fields: { customerId: fixed(id('customers')), name: text, budgetMinutes: int(0) }, unique: [['customerId', 'name']], filters: { customerId: text, status: PROJECT_STATUS }, start: () => ({ status: 'active' }),
  view: (row) => { const entries = rows('time-entries', (e) => find('tasks', e.taskId).projectId === row.id).map((e) => view('time-entries', e)); return { ...row, spentMinutes: sum(entries, (e) => e.minutes), cost: sum(entries, (e) => e.cost), ...(V4 ? { billed: sum(rows('bills', (b) => b.projectId === row.id), (b) => b.amount) } : {}) }; },
  blocked: (row) => ['tasks', 'milestones'].some((name) => has(name, (r) => r.projectId === row.id)),
});
move('projects', 'hold', ['active'], 'on_hold');
move('projects', 'resume', ['on_hold'], 'active');
move('projects', 'close', ['active', 'on_hold'], 'closed', (row) => clash(has('tasks', (t) => t.projectId === row.id && t.status !== 'done')));
resource('milestones', {
  fields: { projectId: fixed(id('projects')), name: text, dueDate: date }, filters: { projectId: text }, blocked: (row) => has('tasks', (t) => t.milestoneId === row.id),
  view: (row) => { const all = rows('tasks', (t) => t.milestoneId === row.id); return { ...row, progress: all.length === 0 ? 0 : Math.floor((100 * all.filter((t) => t.status === 'done').length) / all.length) }; },
});
resource('tasks', {
  fields: { projectId: fixed(id('projects')), milestoneId: orNull(id('milestones')), title: text, assigneeId: orNull(id('employees')), estimateMinutes: int(0) }, filters: { projectId: text, assigneeId: text, status: oneOf('todo', 'doing', 'done') }, start: () => ({ status: 'todo' }),
  rule: (next, old) => clash((next.milestoneId && find('milestones', next.milestoneId).projectId !== next.projectId) || (!old && find('projects', next.projectId).status !== 'active')),
  blocked: (row) => has('time-entries', (e) => e.taskId === row.id) || has('prerequisites', (r) => r.otherId === row.id), drop: (row) => wipe('prerequisites', (r) => r.taskId === row.id),
});
const before = (taskId: string): Row[] => rows('prerequisites', (r) => r.taskId === taskId).map((r) => find('tasks', r.otherId)).sort(by((t) => t.title));
const reaches = (from: string, to: string): boolean => from === to || before(from).some((t) => reaches(t.id, to));
move('tasks', 'start', ['todo'], 'doing', (row) => clash(!row.assigneeId || find('projects', row.projectId).status !== 'active' || before(row.id).some((t) => t.status !== 'done')));
move('tasks', 'finish', ['doing'], 'done');
move('tasks', 'reopen', ['done'], 'todo');
route('PUT /tasks/:id/prerequisites/:otherId', ({ p }) => {
  const [task, other] = [find('tasks', p[0]!), find('tasks', p[1]!)]; clash(task.projectId !== other.projectId || reaches(other.id, task.id));
  if (!has('prerequisites', (r) => r.taskId === task.id && r.otherId === other.id)) insert('prerequisites', { taskId: task.id, otherId: other.id });
  return [200, before(task.id)];
});
route('GET /tasks/:id/prerequisites', ({ p }) => { find('tasks', p[0]!); return [200, before(p[0]!)]; });
route('DELETE /tasks/:id/prerequisites/:otherId', ({ p }) => { const row = rows('prerequisites', (r) => r.taskId === p[0] && r.otherId === p[1])[0]; gone(!row); table('prerequisites').delete(row!.id); return [204]; });
resource('time-entries', {
  fields: { taskId: fixed(id('tasks')), employeeId: fixed(id('employees')), date: fixed(date), minutes: int(1, 1440), note: orNull(str(1, 200)), ...(V4 ? { billable: opt(bool, true) } : {}) }, filters: { taskId: text, employeeId: text, from: date, to: date },
  match: (row, { from, to, ...filter }) => equals(row, filter) && (!from || row.date >= from) && (!to || row.date <= to), start: (body) => ({ rate: find('employees', body.employeeId).hourlyRate, ...(V4 ? { billId: null } : {}) }), blocked: (row) => row.billId,
  view: ({ rate, ...row }) => ({ ...row, cost: Math.floor((row.minutes * rate) / 60) } as Row),
  rule: (next, old) => {
    clash(old?.billId);
    clash(!old && (find('tasks', next.taskId).status !== 'doing' || has('absences', (a) => a.employeeId === next.employeeId && a.status === 'approved' && a.from <= next.date && next.date <= a.to)));
    clash(next.minutes + sum(rows('time-entries', (e) => e.id !== old?.id && e.employeeId === next.employeeId && e.date === next.date), (e) => e.minutes) > 1440);
  },
});

if (V4) {
  route('POST /projects/:id/bills', ({ p, body }) => {
    const { until } = readBody({ until: date }, body); find('projects', p[0]!);
    const due = rows('time-entries', (e) => e.billable && !e.billId && e.date <= until && find('tasks', e.taskId).projectId === p[0]); clash(due.length === 0);
    const bill = insert('bills', { projectId: p[0], until, entries: due.length, minutes: sum(due, (e) => e.minutes), amount: sum(due, (e) => view('time-entries', e).cost) }); for (const entry of due) entry.billId = bill.id;
    return [201, bill];
  });
  route('GET /projects/:id/bills', ({ p }) => { find('projects', p[0]!); return [200, rows('bills', (b) => b.projectId === p[0])]; });
  route('DELETE /projects/:id/bills/:billId', ({ p }) => {
    find('projects', p[0]!); gone(find('bills', p[1]!).projectId !== p[0]); for (const entry of rows('time-entries', (e) => e.billId === p[1])) entry.billId = null; table('bills').delete(p[1]!); return [204];
  });
}

// Support
resource('equipment', {
  fields: { serial: text, productId: fixed(id('products')), customerId: fixed(id('customers')), installedOn: date, warrantyMonths: int(0, 120) }, unique: [['serial']], filters: { customerId: text, productId: text },
  view: (row) => ({ ...row, warrantyUntil: addMonths(row.installedOn, row.warrantyMonths) }), blocked: (row) => ['support-tickets', 'maintenance-plans'].some((name) => has(name, (r) => r.equipmentId === row.id)),
});
resource('maintenance-plans', {
  fields: { equipmentId: fixed(id('equipment')), name: text, everyDays: int(1, 3650), lastDoneOn: date }, filters: { equipmentId: text, dueOn: date }, view: (row) => ({ ...row, nextDueOn: addDays(row.lastDoneOn, row.everyDays) }),
  match: (row, { dueOn, ...filter }) => equals(row, filter) && (!dueOn || row.nextDueOn <= dueOn),
});
action('maintenance-plans', 'done', { date }, (row, body) => { clash(body.date < row.lastDoneOn); row.lastDoneOn = body.date; });
const PRIORITY = oneOf('low', 'normal', 'high', 'urgent');
resource('sla-policies', { fields: { priority: PRIORITY, responseHours: int(1, 720) }, unique: [['priority']] });
const tagsOf = (ticketId: string): Row[] => rows('ticket-tags', (r) => r.ticketId === ticketId).map((r) => find('tags', r.tagId)).sort(by((t) => t.name));
const dueAt = (ticket: Row): string | null => { const policy = rows('sla-policies', (r) => r.priority === ticket.priority)[0]; return policy ? new Date(Date.parse(ticket.openedAt) + policy.responseHours * 3_600_000).toISOString() : null; };
resource('support-tickets', {
  fields: { customerId: fixed(id('customers')), equipmentId: orNull(id('equipment')), subject: text, priority: PRIORITY, openedAt: fixed(instant) }, skip: 'DELETE',
  filters: { customerId: text, status: oneOf('open', 'in_progress', 'resolved', 'closed', ...(V3 ? ['waiting'] : [])), priority: PRIORITY, assigneeId: text, tagId: text }, match: (row, { tagId, ...filter }) => equals(row, filter) && (!tagId || tagsOf(row.id).some((t) => t.id === tagId)),
  rule: (next, old) => clash(old?.status === 'closed' || (next.equipmentId && find('equipment', next.equipmentId).customerId !== next.customerId)), start: () => ({ status: 'open', assigneeId: null, ...(V3 ? { waitingUntil: null } : {}) }), after: (row, body) => { if (body.priority) row.dueAt = dueAt(row); },
});
action('support-tickets', 'assign', { employeeId: id('employees') }, (row, { employeeId }) => { clash(!find('employees', employeeId).active || !['open', 'in_progress'].includes(row.status)); row.assigneeId = employeeId; row.status = 'in_progress'; });
const resume = (row: Row): void => { row.status = 'in_progress'; row.waitingUntil = null; };
if (V3) {
  action('support-tickets', 'wait', { until: date }, (row, { until }) => { clash(row.status !== 'in_progress'); row.status = 'waiting'; row.waitingUntil = until; });
  action('support-tickets', 'resume', {}, (row) => { clash(row.status !== 'waiting'); resume(row); });
}
move('support-tickets', 'resolve', ['in_progress'], 'resolved');
move('support-tickets', 'reopen', ['resolved'], 'in_progress');
move('support-tickets', 'close', ['resolved'], 'closed');
action('support-tickets', 'comments', { employeeId: orNull(id('employees')), text: str(1, 1000), internal: opt(bool, false) }, (row, body) => { clash(row.status === 'closed'); if (row.status === 'waiting' && body.employeeId === null) resume(row); return insert('comments', { ticketId: row.id, ...body, createdAt: now() }) as never; }, 201, (_row, comment) => comment);
route('GET /support-tickets/:id/comments', ({ p }) => { find('support-tickets', p[0]!); return [200, rows('comments', (c) => c.ticketId === p[0])]; });
resource('tags', { fields: { name: text }, unique: [['name']], drop: (row) => wipe('ticket-tags', (r) => r.tagId === row.id) });
route('PUT /support-tickets/:id/tags/:tagId', ({ p }) => { find('support-tickets', p[0]!); find('tags', p[1]!); if (!has('ticket-tags', (r) => r.ticketId === p[0] && r.tagId === p[1])) insert('ticket-tags', { ticketId: p[0], tagId: p[1] }); return [200, tagsOf(p[0]!)]; });
route('GET /support-tickets/:id/tags', ({ p }) => { find('support-tickets', p[0]!); return [200, tagsOf(p[0]!)]; });
route('DELETE /support-tickets/:id/tags/:tagId', ({ p }) => { const row = rows('ticket-tags', (r) => r.ticketId === p[0] && r.tagId === p[1])[0]; gone(!row); table('ticket-tags').delete(row!.id); return [204]; });

// Reports
function range(query: URLSearchParams, more: Fields = {}): Row { const input = readQuery({ from: date, to: date, ...more }, query, true); bad(input.to < input.from); return input; }
route('GET /reports/revenue', ({ query }) => {
  const { from, to } = range(query); const found = rows('invoices', (i) => i.date >= from && i.date <= to); const customers = [...new Set(found.map((i) => i.customerId))];
  return [200, customers.map((customerId) => { const own = found.filter((i) => i.customerId === customerId); return { customerId, name: find('customers', customerId).name, invoices: own.length, net: sum(own, (i) => i.net), gross: sum(own, (i) => i.gross) }; }).sort(by((r) => -r.net, (r) => r.name))];
});
route('GET /reports/receivables', ({ query }) => {
  const { on } = readQuery({ on: date }, query, true);
  const customers = rows('customers').map((c) => { const own = invoicesOf(c.id); return { customerId: c.id, name: c.name, open: sum(own, (i) => i.open), overdue: sum(own.filter((i) => i.dueDate < on), (i) => i.open) }; }).filter((c) => c.open > 0).sort(by((c) => c.name));
  return [200, { open: sum(customers, (c) => c.open), overdue: sum(customers, (c) => c.overdue), customers }];
});
route('GET /reports/low-stock', () => [200, rows('products').map((p) => view('products', p)).filter((p) => (V2 ? p.status === 'active' : !p.discontinued) && p.available < p.minStock).sort(by((p) => p.sku)).map((p) => ({ productId: p.id, sku: p.sku, available: p.available, minStock: p.minStock, missing: p.minStock - p.available }))]);
route('GET /reports/stock-value', ({ query }) => {
  const { warehouseId } = readQuery({ warehouseId: text }, query, true); find('warehouses', warehouseId);
  const items = stockIn(warehouseId).map((g) => ({ productId: g.productId, quantity: g.quantity, value: g.quantity * find('products', g.productId).price })); return [200, { warehouseId, items, total: sum(items, (i) => i.value) }];
});
route('GET /reports/workload', ({ query }) => {
  const { from, to, employeeId } = range(query, { employeeId: text }); find('employees', employeeId);
  const entries = rows('time-entries', (e) => e.employeeId === employeeId && e.date >= from && e.date <= to).map((e) => ({ ...view('time-entries', e), projectId: find('tasks', e.taskId).projectId }) as Row);
  const projects = [...new Set(entries.map((e) => e.projectId))].map((projectId) => ({ projectId, name: find('projects', projectId).name, minutes: sum(entries.filter((e) => e.projectId === projectId), (e) => e.minutes) })).sort(by((p) => p.name));
  return [200, { employeeId, minutes: sum(entries, (e) => e.minutes), cost: sum(entries, (e) => e.cost), projects }];
});
if (V2) {
  route('GET /reports/expiring', ({ query }) => {
    const { on } = readQuery({ on: date }, query, true);
    return [200, rows('batches').map((b) => view('batches', b)).filter((b) => b.stock > 0 && b.expiresOn && b.expiresOn <= on).map((b) => ({ batchId: b.id, number: b.number, productId: b.productId, sku: skuOf(b), expiresOn: b.expiresOn, stock: b.stock })).sort(by((b) => b.expiresOn, (b) => b.sku, (b) => b.number))];
  });
  route('GET /batches/:id/trace', ({ p }) => {
    find('batches', p[0]!); const out = new Map<string, Row>();
    for (const shipment of rows('shipments')) {
      const shipped = sum(shipment.lines.filter((l: Row) => l.batchId === p[0]), (l) => l.quantity); if (shipped === 0) continue;
      const { customerId } = find('sales-orders', shipment.orderId); const entry = out.get(customerId) ?? { customerId, name: find('customers', customerId).name, shipped: 0, returned: 0 };
      entry.shipped += shipped; entry.returned += sum(rows('returns', (r) => r.shipmentId === shipment.id && r.batchId === p[0]), (r) => r.quantity); out.set(customerId, entry);
    }
    return [200, [...out.values()].sort(by((e) => e.name))];
  });
}

if (process.env.ROUTES) { console.log(routes.length); process.exit(); }
// A literal path such as /reports/revenue wins over one with a parameter: more fixed parts come first.
routes.sort((left, right) => left.parts.filter((part) => part.startsWith(':')).length - right.parts.filter((part) => part.startsWith(':')).length);
Bun.serve({
  hostname: '127.0.0.1', port: Number(process.env.PORT ?? 3000),
  async fetch(request) {
    const url = new URL(request.url); const parts = url.pathname.split('/').slice(1).map(decodeURIComponent);
    const found = routes.find((r) => r.method === request.method && r.parts.length === parts.length && r.parts.every((part, at) => part.startsWith(':') || part === parts[at]));
    if (!found) return Response.json({ statusCode: 404 }, { status: 404 });
    try {
      const raw = await request.text(); let body: any;
      if (raw) try { body = JSON.parse(raw); } catch { bad(true); }
      const [status, answer] = found.run({ p: parts.filter((_, at) => found.parts[at]!.startsWith(':')), body, query: url.searchParams });
      return status === 204 ? new Response(null, { status }) : Response.json(answer, { status });
    } catch (error) {
      const status = error instanceof Refusal ? error.status : 500; if (status === 500) console.error(error);
      return Response.json({ statusCode: status }, { status });
    }
  },
});
