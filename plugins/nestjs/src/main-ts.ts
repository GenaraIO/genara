// ValidationPipe deletes some of these names itself and class-transformer leaves out the others, so neither would refuse them.
const STRICT_PIPE = `// Refuses an unknown field with a name every object has, such as "constructor", which ValidationPipe would drop without a word.
class StrictValidationPipe extends ValidationPipe {
  protected override stripProtoKeys(value: unknown): void {
    const open = [value];
    while (open.length > 0) {
      for (const [key, inner] of Object.entries(open.pop() ?? {})) {
        if (key in Object.prototype || key === 'prototype') throw new BadRequestException([\`property \${key} should not exist\`]);
        if (typeof inner === 'object') open.push(inner);
      }
    }
  }
}
`;

// src/main.ts as genara/nestjs writes it; genara/swagger adds its lines to it.
export const MAIN_TS = `import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import * as dotenv from 'dotenv';

${STRICT_PIPE}
async function bootstrap() {
dotenv.config();

const app = await NestFactory.create(AppModule);
// SIGTERM closes the connections of the app and lets the event in work end.
app.enableShutdownHooks();
app.useGlobalPipes(
  new StrictValidationPipe({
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
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import * as dotenv from 'dotenv';
import { AppModule } from './app.module';

${STRICT_PIPE}
async function bootstrap() {
  dotenv.config();
  const app = await NestFactory.create(AppModule);
  // SIGTERM closes the connections of the app and lets the event in work end.
  app.enableShutdownHooks();
  app.useGlobalPipes(new StrictValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(process.env.PORT || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
`;

/** The same for an app whose model has a field such as "constructor": it takes and answers it under that name. */
export function useFieldNames(main: string): string {
  return main
    .replace(`${STRICT_PIPE}\n`, '')
    .replace("import { AppModule } from './app.module';\n", "import { AppModule } from './app.module';\nimport { FieldNamesPipe, toCode, toModel } from './utils/field-names';\n")
    .replace("import { BadRequestException, ValidationPipe } from '@nestjs/common';\n", "import type { NestExpressApplication } from '@nestjs/platform-express';\n")
    // Takes the line that creates the app, with its indent, and nothing else.
    .replace(/( *)const app = (await .*)\n/, "$1const app: NestExpressApplication = $2\n$1app.useBodyParser('json', { reviver: toCode });\n$1app.set('json replacer', toModel);\n")
    .replace('new StrictValidationPipe(', 'new FieldNamesPipe(');
}
