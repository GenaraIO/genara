import { Controller, Get } from '@nestjs/common';
import { UiServiceService } from './ui-service.service';

@Controller('ui-service')
export class UiServiceController {
  constructor(private readonly uiService: UiServiceService) {}

  @Get('/')
  serveWebsite(): Promise<unknown> {
    return this.uiService.serveWebsite();
  }
}
