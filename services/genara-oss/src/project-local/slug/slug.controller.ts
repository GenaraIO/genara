import { Body, Controller, Param, Put } from '@nestjs/common';

import { ChangeProjectSlug } from '../../dto/change-project-slug.dto';
import { GetProjectResponse } from '../../dto/get-project-response.dto';
import { SlugService } from './slug.service';

@Controller('project-local')
export class SlugController {
  constructor(private readonly slug: SlugService) {}

  @Put('/:projectId/slug')
  changeProjectSlug(
    @Param('projectId') projectId: string,
    @Body() body: ChangeProjectSlug,
  ): Promise<GetProjectResponse> {
    return this.slug.changeProjectSlug(projectId, body);
  }
}
