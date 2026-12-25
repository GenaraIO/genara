import { Injectable, NotImplementedException } from '@nestjs/common';
import { LocalDbPrismaService } from '../local-db.prisma.service';

@Injectable()
export class LocalServiceService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async listLocalPlugins(): Promise<void> {
    throw new NotImplementedException('GET /plugins');
  }

  async registerLocalPlugin(): Promise<void> {
    throw new NotImplementedException('POST /plugins');
  }

  async removeLocalPlugin(): Promise<void> {
    throw new NotImplementedException('DELETE /plugins/:id');
  }
}
