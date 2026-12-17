// The ioredis range of the client every NestJS app gets.
export const IOREDIS_VERSION = '^5.11.1';

// "my-cache" becomes "MyCache" for the class name; the split is on dashes.
export const toPascal = (name: string): string =>
  name
    .split('-')
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');

// "my-cache" becomes "MY_CACHE_URL"; the regex turns every dash into an underscore.
export const buildEnvKey = (tool: string): string => `${tool.toUpperCase().replace(/-/g, '_')}_URL`;

// "my-cache" becomes "MY_CACHE_PASSWORD"; the regex turns every dash into an underscore.
export const buildPasswordKey = (tool: string): string => `${tool.toUpperCase().replace(/-/g, '_')}_PASSWORD`;

export const buildDefaultUrl = (tool: string): string => `redis://${tool}:6379`;

export const buildFileName = (tool: string): string => `${tool}.valkey.service`;

/** The client of one tool for one service: that service is the Valkey user, its password comes from <TOOL>_PASSWORD. */
export const buildClientService = (tool: string, service: string): string => `import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class ${toPascal(tool)}ValkeyService extends Redis implements OnModuleDestroy {
  constructor() {
    // The user is this service; the password goes into the URL so no option can drop it.
    const url = new URL(process.env.${buildEnvKey(tool)} ?? '${buildDefaultUrl(tool)}');
    url.username = '${service}';
    if (process.env.${buildPasswordKey(tool)}) url.password = process.env.${buildPasswordKey(tool)};
    super(url.toString());
  }

  async onModuleDestroy() {
    await this.quit();
  }
}
`;
