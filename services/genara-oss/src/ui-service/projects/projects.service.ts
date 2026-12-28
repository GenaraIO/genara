import { Injectable } from '@nestjs/common';
import { CatalogService } from '../../plugin-service/catalog/catalog.service';
import { DefaultsService } from '../../project-local/defaults/defaults.service';
import { SlugService } from '../../project-local/slug/slug.service';
import { SlugsService } from '../../project-local/slugs/slugs.service';
import { PurgeService } from '../../project-service/purge/purge.service';
import { RestoreService } from '../../project-service/restore/restore.service';
import { TrashService } from '../../project-service/trash/trash.service';
import { refusePage } from '../../refuse-page';

import {
  DuplicateService,
} from '../../project-service/duplicate/duplicate.service';
import {
  ProjectServiceService,
} from '../../project-service/project-service/project-service.service';
import {
  ServicesService,
} from '../../project-service/services/services.service';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly defaults: DefaultsService,
    private readonly slug: SlugService,
    private readonly slugs: SlugsService,
    private readonly duplicate: DuplicateService,
    private readonly purge: PurgeService,
    private readonly restore: RestoreService,
    private readonly services: ServicesService,
    private readonly trash: TrashService,
    private readonly projectService: ProjectServiceService,
  ) {}

  async listProjects(): Promise<unknown> {
    return refusePage();
  }
}
