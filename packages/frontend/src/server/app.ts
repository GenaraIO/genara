import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppModule } from '../../../../services/genara-oss/src/app.module';
import { useCore } from '../../../../services/genara-oss/src/call-core';
import { prepareData } from '../../../core/src/server/data';
import { handleApiRequest } from '../../../core/src/server/api/router';

type Holder = { genaraApp?: Promise<INestApplicationContext> };

// Next bundles every route on its own; the one application is shared by name.
const holder = globalThis as unknown as Holder;

async function start(): Promise<INestApplicationContext> {
  await prepareData();
  useCore(handleApiRequest);
  return NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
}

export const getApp = (): Promise<INestApplicationContext> => {
  // A failed start must not stay cached: the next request tries again.
  holder.genaraApp ??= start().catch((error: unknown) => {
    holder.genaraApp = undefined;
    throw error;
  });
  return holder.genaraApp;
};
