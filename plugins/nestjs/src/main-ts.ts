/**
 * src/main.ts, portiert aus dem eingefrorenen Template (2026-08-26).
 *
 * Inhalt ist der gemessene Template-Render, nicht abgetippt: 920 Bytes, sha1
 * 3db42867543a6935bca38ec61096ff5a4fd4dba0. Der Paritaetstest in code-generator-service vergleicht diese
 * Datei byteweise gegen den Template-Render -- ein Zeichen Unterschied macht ihn rot
 * (gegengeprueft an nest-cli.json).
 */
export const MAIN_TS = `import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import * as dotenv from 'dotenv';

async function bootstrap() {
dotenv.config();

const app = await NestFactory.create(AppModule);
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true, // strip unknown properties
    forbidNonWhitelisted: true, // throw if unknown properties are present
    transform: true, // transform payloads to DTO instances
  }),
);
// Internal by default: the gateway is the only external entrance, so a browser
// never talks to this service directly. Opening CORS is a deliberate later step.
app.enableCors({ origin: false });

const port = process.env.PORT || 3020;
// No global prefix: the gateway routes /api/<service>/* and strips the prefix
// before the request arrives, so the service must serve at /.

await app.listen(port);
}
bootstrap();`;
