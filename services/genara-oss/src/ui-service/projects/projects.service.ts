import { Injectable } from '@nestjs/common';
import { refusePage } from '../../refuse-page';

import { CatalogService } from '../../plugin-service/catalog/catalog.service';
import {
  DefaultsService,
} from '../../project-service/defaults/defaults.service';
import {
  DuplicateService,
} from '../../project-service/duplicate/duplicate.service';
import { ImportService } from '../../project-service/import/import.service';
import {
  ProjectServiceService,
} from '../../project-service/project-service/project-service.service';
import { PurgeService } from '../../project-service/purge/purge.service';
import { RestoreService } from '../../project-service/restore/restore.service';
import {
  ServicesService,
} from '../../project-service/services/services.service';
import { SlugService } from '../../project-service/slug/slug.service';
import { TrashService } from '../../project-service/trash/trash.service';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly defaults: DefaultsService,
    private readonly duplicate: DuplicateService,
    private readonly import_: ImportService,
    private readonly purge: PurgeService,
    private readonly restore: RestoreService,
    private readonly services: ServicesService,
    private readonly slug: SlugService,
    private readonly trash: TrashService,
    private readonly projectService: ProjectServiceService,
  ) {}

  async listProjects(): Promise<unknown> {
    return refusePage();
  }
}
