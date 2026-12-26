import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ArtifactPackage } from '../../dto/artifact-package.dto';
import type { ArtifactRef } from '../../dto/artifact-ref.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';

@Injectable()
export class ArtifactsService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async artifactVersions(namespaceId: string, name: string): Promise<unknown> {
    return callCore('GET', ['plugin-service', 'artifacts', namespaceId, name]);
  }

  async artifactMaintainer(
    namespaceId: string,
    name: string,
  ): Promise<unknown> {
    return callCore('GET', ['plugin-service', 'artifacts', namespaceId, name, 'maintainer']);
  }

  async updateArtifactVersion(
    namespaceId: string,
    name: string,
    version: string,
  ): Promise<unknown> {
    return callCore('PATCH', ['plugin-service', 'artifacts', namespaceId, name, version]);
  }

  async artifact(params: ArtifactRef): Promise<ArtifactPackage> {
    return callCore('GET', ['plugin-service', 'artifacts', params.namespaceId, params.name, params.version]);
  }
}
