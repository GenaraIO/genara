import { Controller, Get } from '@nestjs/common';
import { UiServiceService } from './ui-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('ui-service')
export class UiServiceController {
  constructor(private readonly service: UiServiceService) {}

  @Get('/')
  serveWebsite(): Promise<void> {
    return this.service.serveWebsite();
  }
}
