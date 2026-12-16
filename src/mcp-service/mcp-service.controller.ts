import { Controller, Post } from '@nestjs/common';
import { McpServiceService } from './mcp-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('mcp-service')
export class McpServiceController {
  constructor(private readonly service: McpServiceService) {}

  @Post('/mcp')
  mcp(): Promise<void> {
    return this.service.mcp();
  }
}
