import { Controller, Get, Param } from '@nestjs/common';

import { ArtifactPackage } from '../../dto/artifact-package.dto';
import { ArtifactRef } from '../../dto/artifact-ref.dto';
import { ArtifactsService } from './artifacts.service';

@Controller('plugin-service')
export class ArtifactsController {
  constructor(private readonly artifacts: ArtifactsService) {}

  @Get('/artifacts/:namespaceId/:name')
  artifactVersions(
    @Param('namespaceId') namespaceId: string,
    @Param('name') name: string,
  ): Promise<unknown> {
    return this.artifacts.artifactVersions(namespaceId, name);
  }

  @Get('/artifacts/:namespaceId/:name/:version')
  artifact(@Param() params: ArtifactRef): Promise<ArtifactPackage> {
    return this.artifacts.artifact(params);
  }
}
