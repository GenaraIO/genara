import { Injectable, NotImplementedException } from '@nestjs/common';
import { ArtifactPackage } from '../dto/artifact-package.dto';
import { ArtifactRef } from '../dto/artifact-ref.dto';
import { ContributionsResult } from '../dto/contributions-result.dto';
import { PluginManifest } from '../dto/plugin-manifest.dto';
import { ProjectRef } from '../dto/project-ref.dto';
import { PublishArtifact } from '../dto/publish-artifact.dto';
import { PublishedVersion } from '../dto/published-version.dto';

@Injectable()
export class PluginServiceService {
  async artifact(params: ArtifactRef): Promise<ArtifactPackage> {
    throw new NotImplementedException('GET /artifacts/:namespaceId/:name/:version');
  }

  async artifactLookup(): Promise<void> {
    throw new NotImplementedException('GET /artifact-lookup');
  }

  async artifactMaintainer(): Promise<void> {
    throw new NotImplementedException('GET /artifacts/:namespaceId/:name/maintainer');
  }

  async artifactVersions(): Promise<void> {
    throw new NotImplementedException('GET /artifacts/:namespaceId/:name');
  }

  async catalog(): Promise<PluginManifest[]> {
    throw new NotImplementedException('GET /catalog');
  }

  async contributions(query: ProjectRef): Promise<ContributionsResult> {
    throw new NotImplementedException('GET /contributions');
  }

  async listLocalPlugins(): Promise<void> {
    throw new NotImplementedException('GET /local');
  }

  async publish(body: PublishArtifact): Promise<PublishedVersion> {
    throw new NotImplementedException('POST /publish');
  }

  async registerLocalPlugin(): Promise<void> {
    throw new NotImplementedException('POST /local');
  }

  async removeLocalPlugin(): Promise<void> {
    throw new NotImplementedException('DELETE /local/:id');
  }

  async updateArtifactVersion(): Promise<void> {
    throw new NotImplementedException('PATCH /artifacts/:namespaceId/:name/:version');
  }
}
