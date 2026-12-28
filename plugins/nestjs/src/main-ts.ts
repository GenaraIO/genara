// src/main.ts as genara/nestjs writes it; genara/swagger adds its lines to it.
export const MAIN_TS = `import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import * as dotenv from 'dotenv';

async function bootstrap() {
dotenv.config();

const app = await NestFactory.create(AppModule);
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
import * as dotenv from 'dotenv';
import { AppModule } from './app.module';

async function bootstrap() {
  dotenv.config();
  const app = await NestFactory.create(AppModule);
  // SIGTERM closes the connections of the app and lets the event in work end.
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(process.env.PORT || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
`;
