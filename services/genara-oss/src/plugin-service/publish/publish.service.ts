import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { PublishArtifact } from '../../dto/publish-artifact.dto';
import type { PublishedVersion } from '../../dto/published-version.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';

@Injectable()
export class PublishService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async publish2(body: PublishArtifact): Promise<PublishedVersion> {
    return callCore('POST', ['plugin-service', 'publish'], { body });
  }
}
