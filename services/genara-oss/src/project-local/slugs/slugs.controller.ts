import { Controller, Get } from '@nestjs/common';

import { ProjectSlugRef } from '../../dto/project-slug-ref.dto';
import { SlugsService } from './slugs.service';

@Controller('project-local')
export class SlugsController {
  constructor(private readonly slugs: SlugsService) {}

  @Get('/slugs')
  listProjectSlugs(): Promise<ProjectSlugRef[]> {
    return this.slugs.listProjectSlugs();
  }
}
