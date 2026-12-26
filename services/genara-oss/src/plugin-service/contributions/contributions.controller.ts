import { Controller, Get, Query } from '@nestjs/common';

import { ContributionsResult } from '../../dto/contributions-result.dto';
import { ProjectRef } from '../../dto/project-ref.dto';
import { ContributionsService } from './contributions.service';

@Controller('plugin-service')
export class ContributionsController {
  constructor(private readonly contributions: ContributionsService) {}

  @Get('/contributions')
  contributions2(@Query() query: ProjectRef): Promise<ContributionsResult> {
    return this.contributions.contributions2(query);
  }
}
