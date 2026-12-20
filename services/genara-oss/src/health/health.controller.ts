import { Controller, Get } from '@nestjs/common';

@Controller()
export class HealthController {
  @Get('health')
  live(): { status: 'ok'; service: string } {
    return { status: 'ok', service: "genara-oss" };
  }

  @Get('ready')
  ready(): { status: 'ready' } {
    return { status: 'ready' };
  }
}
