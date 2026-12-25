import { Controller, Post } from '@nestjs/common';
import { LocalServiceService } from './local-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('local-service')
export class LocalServiceController {
  constructor(private readonly service: LocalServiceService) {}

  @Post('/plugins')
  registerLocalPlugin(): Promise<void> {
    return this.service.registerLocalPlugin();
  }
}
