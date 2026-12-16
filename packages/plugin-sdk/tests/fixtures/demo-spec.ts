import type { ProjectSpec } from '@genara-io/declaration';

export const DEMO_SPEC: ProjectSpec = {
  id: 'proj-1',
  name: 'Billing',
  services: [
    {
      id: 'svc-api',
      name: 'billing-api',
      language: 'typescript',
      framework: 'nestjs',
      port: 3000,
      exposedAt: '/api/billing',
      database: 'billingdb',
    },
  ],
  dataTypes: [
    {
      id: 'dt-invoice',
      name: 'Invoice',
      fields: [
        { id: 'f1', name: 'id', dataTypeId: 'UUID', isRequired: true, isArray: false },
        { id: 'f2', name: 'amount', dataTypeId: 'NUMBER', isRequired: true, isArray: false },
        { id: 'f3', name: 'dueDate', dataTypeId: 'DATE', isRequired: false, isArray: false },
        { id: 'f4', name: 'tags', dataTypeId: 'STRING', isRequired: false, isArray: true },
        { id: 'f5', name: 'customerEmail', dataTypeId: 'EMAIL', isRequired: true, isArray: false, pii: true },
      ],
    },
    {
      id: 'dt-customer',
      name: 'Customer',
      fields: [
        { id: 'f6', name: 'id', dataTypeId: 'UUID', isRequired: true, isArray: false },
        { id: 'f7', name: 'name', dataTypeId: 'STRING', isRequired: true, isArray: false, pii: true },
        { id: 'f8', name: 'active', dataTypeId: 'BOOLEAN', isRequired: true, isArray: false },
      ],
    },
  ],
  endpoints: [
    { id: 'e1', path: '/', method: 'GET', operation: 'findAll', serviceId: 'svc-api' },
    { id: 'e2', path: '/:id', method: 'GET', operation: 'findOne', serviceId: 'svc-api' },
    { id: 'e3', path: '/', method: 'POST', operation: 'create', serviceId: 'svc-api', requiresAuth: true },
    { id: 'e4', path: '/:id', method: 'DELETE', operation: 'remove', serviceId: 'svc-api', requiresAuth: true },
  ],
};

/** A minimal host project, so the seams have something to weave into. */
export const HOST_FILES: Record<string, string> = {
  'src/app.module.ts':
    "import { Module } from '@nestjs/common';\n\n" +
    '@Module({\n' +
    '  imports: [],\n' +
    '  controllers: [],\n' +
    '  providers: [],\n' +
    '})\n' +
    'export class AppModule {}\n',
  'src/main.ts':
    "import { NestFactory } from '@nestjs/core';\n" +
    "import { AppModule } from './app.module.js';\n\n" +
    'async function bootstrap() {\n' +
    '  const app = await NestFactory.create(AppModule);\n' +
    '  await app.listen(3000);\n' +
    '}\n' +
    'bootstrap();\n',
};
