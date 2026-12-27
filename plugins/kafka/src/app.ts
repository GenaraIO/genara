import type { AppUnit, PluginContext } from '@genara-io/plugin-sdk';
import type { AppEvents } from './flows.js';

/** An app that sends or reads events, and the two sides it has. */
export type App = { unit: AppUnit; events: AppEvents };

/** How one framework gets its client; `isApp` looks for a file the framework plugin writes. */
export type Framework = { isApp(ctx: PluginContext, app: App): Promise<boolean>; write(ctx: PluginContext, app: App): Promise<void> };
