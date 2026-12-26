import { Controller, Get, Post } from '@nestjs/common';
import { PluginsService } from './plugins.service';

@Controller('local-service')
export class PluginsController {
  constructor(private readonly plugins: PluginsService) {}

  @Get('/plugins')
  listLocalPlugins(): Promise<unknown> {
    return this.plugins.listLocalPlugins();
  }

  @Post('/plugins')
  registerLocalPlugin(): Promise<unknown> {
    return this.plugins.registerLocalPlugin();
  }
}
