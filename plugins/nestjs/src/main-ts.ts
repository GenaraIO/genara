// ValidationPipe never sees a field named as a member of every object: class-transformer leaves it out. The JSON parser still has it.
const REFUSE_BUILT_IN = `// Without this a field such as "constructor" would vanish instead of answering 400 like any unknown one.
const refuseBuiltIn = (key: string, value: unknown): unknown => {
  if (key in Object.prototype || key === 'prototype') throw new SyntaxError(\`property \${key} should not exist\`);
  return value;
};
`;

// src/main.ts as genara/nestjs writes it; genara/swagger adds its lines to it.
export const MAIN_TS = `import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as dotenv from 'dotenv';

${REFUSE_BUILT_IN}
async function bootstrap() {
dotenv.config();

const app: NestExpressApplication = await NestFactory.create(AppModule);
app.useBodyParser('json', { reviver: refuseBuiltIn });
// SIGTERM closes the connections of the app and lets the event in work end.
app.enableShutdownHooks();
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true, // strip unknown properties
    forbidNonWhitelisted: true, // throw if unknown properties are present
    transform: true, // transform payloads to DTO instances
  }),
);
const port = process.env.PORT || 3020;
// Without HOST on every address.
await app.listen(port, process.env.HOST ?? '');
}
bootstrap();`;

// A workload listens on this machine only, unless HOST names an address (decision 2026-11-05).
export const WORKLOAD_MAIN_TS = `import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as dotenv from 'dotenv';
import { AppModule } from './app.module';

${REFUSE_BUILT_IN}
async function bootstrap() {
  dotenv.config();
  const app: NestExpressApplication = await NestFactory.create(AppModule);
  app.useBodyParser('json', { reviver: refuseBuiltIn });
  // SIGTERM closes the connections of the app and lets the event in work end.
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(process.env.PORT || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
`;

/** The same for an app whose model has a field such as "constructor": it takes and answers it under that name. */
export function useFieldNames(main: string): string {
  return main
    .replace(`${REFUSE_BUILT_IN}\n`, '')
    .replace("import { AppModule } from './app.module';\n", "import { AppModule } from './app.module';\nimport { FieldNamesPipe, toCode, toModel } from './utils/field-names';\n")
    .replace("app.useBodyParser('json', { reviver: refuseBuiltIn });\n", "app.useBodyParser('json', { reviver: toCode });\napp.set('json replacer', toModel);\n")
    .replace("import { ValidationPipe } from '@nestjs/common';\n", '')
    .replace('new ValidationPipe(', 'new FieldNamesPipe(');
}
