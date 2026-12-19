import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ArtifactPackage } from '../dto/artifact-package.dto';
import { ArtifactRef } from '../dto/artifact-ref.dto';
import { ContributionsResult } from '../dto/contributions-result.dto';
import { PluginManifest } from '../dto/plugin-manifest.dto';
import { ProjectRef } from '../dto/project-ref.dto';
import { PublishArtifact } from '../dto/publish-artifact.dto';
import { PublishedVersion } from '../dto/published-version.dto';
import { PluginServiceService } from './plugin-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('plugin-service')
export class PluginServiceController {
  constructor(private readonly service: PluginServiceService) {}

  @Get('/artifacts/:namespaceId/:name/:version')
  artifact(@Param() params: ArtifactRef): Promise<ArtifactPackage> {
    return this.service.artifact(params);
  }

  @Get('/catalog')
  catalog(): Promise<PluginManifest[]> {
    return this.service.catalog();
  }

  @Get('/contributions')
  contributions(@Query() query: ProjectRef): Promise<ContributionsResult> {
    return this.service.contributions(query);
  }

  @Post('/publish')
  publish(@Body() body: PublishArtifact): Promise<PublishedVersion> {
    return this.service.publish(body);
  }

  @Post('/local')
  registerLocalPlugin(): Promise<void> {
    return this.service.registerLocalPlugin();
  }
}
