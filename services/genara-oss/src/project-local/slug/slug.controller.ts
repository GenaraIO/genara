import { Body, Controller, Param, Put } from '@nestjs/common';

import { ChangeProjectSlug } from '../../dto/change-project-slug.dto';
import { ProjectSlugRef } from '../../dto/project-slug-ref.dto';
import { SlugService } from './slug.service';

@Controller('project-local')
export class SlugController {
  constructor(private readonly slug: SlugService) {}

  @Put('/:projectId/slug')
  changeProjectSlug(
    @Param('projectId') projectId: string,
    @Body() body: ChangeProjectSlug,
  ): Promise<ProjectSlugRef> {
    return this.slug.changeProjectSlug(projectId, body);
  }
}
