import { Injectable } from '@nestjs/common';
import { ChangesService } from '../../project-service/changes/changes.service';
import { refusePage } from '../../refuse-page';

import {
  DataTypesService,
} from '../../project-service/data-types/data-types.service';

@Injectable()
export class UiServiceService {
  constructor(
    private readonly changes: ChangesService,
    private readonly dataTypes: DataTypesService,
  ) {}

  async serveWebsite(): Promise<unknown> {
    return refusePage();
  }
}
