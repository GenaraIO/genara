import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { AppModule } from '../../../../services/genara-oss/src/app.module';
import { prepareData } from '../../../core/src/server/data';
import { HistoryServiceService } from '../../../../services/genara-oss/src/history-service/history-service.service';
import { LocalServiceService } from '../../../../services/genara-oss/src/local-service/local-service.service';
import { PluginServiceService } from '../../../../services/genara-oss/src/plugin-service/plugin-service.service';
import { ProjectServiceService } from '../../../../services/genara-oss/src/project-service/project-service.service';
import { UiServiceService } from '../../../../services/genara-oss/src/ui-service/ui-service.service';

type Holder = { genaraApp?: Promise<INestApplicationContext>; genaraServices?: Record<string, unknown> };

// Next bundles every route on its own, so a service class differs per bundle; the instances are shared by name instead.
const holder = globalThis as unknown as Holder;

async function start(): Promise<INestApplicationContext> {
  await prepareData();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  holder.genaraServices = {
    HistoryServiceService: app.get(HistoryServiceService),
    LocalServiceService: app.get(LocalServiceService),
    PluginServiceService: app.get(PluginServiceService),
    ProjectServiceService: app.get(ProjectServiceService),
    UiServiceService: app.get(UiServiceService),
  };
  return app;
}

export const getApp = (): Promise<INestApplicationContext> => {
  // A failed start must not stay cached: the next request tries again.
  holder.genaraApp ??= start().catch((error: unknown) => {
    holder.genaraApp = undefined;
    throw error;
  });
  return holder.genaraApp;
};

export async function getService<T>(name: string): Promise<T> {
  await getApp();
  return holder.genaraServices![name] as T;
}
