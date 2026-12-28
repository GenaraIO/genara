import type { AppUnit, PluginContext } from '@genara-io/plugin-sdk';
import type { AppEvents } from './flows.js';

/** An app that sends or reads events: `name` is what NATS knows it by, `streams` are those its events lie in. */
export type App = { unit: AppUnit; name: string; events: AppEvents; streams: AppStream[] };

/** A stream with all its subjects, also those of other apps: whichever app comes first creates it. */
export type AppStream = { name: string; subjects: string[]; isWorkQueue: boolean };

/** How one framework gets its client; `isApp` looks for a file the framework plugin writes. */
export type Framework = { isApp(ctx: PluginContext, app: App): Promise<boolean>; write(ctx: PluginContext, app: App): Promise<void> };
