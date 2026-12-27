import { Controller, Get } from '@nestjs/common';

import { ProjectDefaults } from '../../dto/project-defaults.dto';
import { DefaultsService } from './defaults.service';

@Controller('project-local')
export class DefaultsController {
  constructor(private readonly defaults: DefaultsService) {}

  @Get('/defaults')
  readProjectDefaults(): Promise<ProjectDefaults> {
    return this.defaults.readProjectDefaults();
  }
}
