// src/main.ts as genara/nestjs writes it; genara/swagger adds its lines to it.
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
const port = process.env.PORT || 3020;
await app.listen(port);
}
bootstrap();`;
