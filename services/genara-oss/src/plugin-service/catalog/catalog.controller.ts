import { Controller, Get } from '@nestjs/common';

import { PluginManifest } from '../../dto/plugin-manifest.dto';
import { CatalogService } from './catalog.service';

@Controller('plugin-service')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('/catalog')
  catalog2(): Promise<PluginManifest[]> {
    return this.catalog.catalog2();
  }
}
