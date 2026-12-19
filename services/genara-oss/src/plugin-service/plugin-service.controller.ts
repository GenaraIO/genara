import { Controller, Post } from '@nestjs/common';
import { PluginServiceService } from './plugin-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('plugin-service')
export class PluginServiceController {
  constructor(private readonly service: PluginServiceService) {}

  @Post('/local')
  registerLocalPlugin(): Promise<void> {
    return this.service.registerLocalPlugin();
  }
}
