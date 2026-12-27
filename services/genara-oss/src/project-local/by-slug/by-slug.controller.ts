import { Controller, Get, Param } from '@nestjs/common';

import { ProjectSlugRef } from '../../dto/project-slug-ref.dto';
import { BySlugService } from './by-slug.service';

@Controller('project-local')
export class BySlugController {
  constructor(private readonly bySlug: BySlugService) {}

  @Get('/by-slug/:slug')
  resolveProjectSlug(@Param('slug') slug: string): Promise<ProjectSlugRef> {
    return this.bySlug.resolveProjectSlug(slug);
  }
}
