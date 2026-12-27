import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { ConnectionGrantAllView } from '../../dto/connection-grant-all-view.dto';
import type { ConnectionQuery } from '../../dto/connection-query.dto';
import type { ConnectionRevokeAllView } from '../../dto/connection-revoke-all-view.dto';
import type { ConnectionSetManyView } from '../../dto/connection-set-many-view.dto';
import type { ConnectionView } from '../../dto/connection-view.dto';
import type { CreateConnectionResult } from '../../dto/create-connection-result.dto';
import type { CreateConnection } from '../../dto/create-connection.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { GrantAllConnections } from '../../dto/grant-all-connections.dto';
import type { RevokeAllConnections } from '../../dto/revoke-all-connections.dto';
import type { ServiceDependency } from '../../dto/service-dependency.dto';
import type { SetManyConnections } from '../../dto/set-many-connections.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ConnectionsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createConnection(
    projectId: string,
    body: CreateConnection,
  ): Promise<CreateConnectionResult> {
    return callCore('POST', ['project-service', projectId, 'connections'], { body });
  }

  async listConnections(
    projectId: string,
    query: ConnectionQuery,
  ): Promise<ConnectionView[]> {
    return callCore('GET', ['project-service', projectId, 'connections'], { query });
  }

  async serviceDependencies(projectId: string): Promise<ServiceDependency[]> {
    return callCore('GET', ['project-service', projectId, 'connections', 'service-dependencies']);
  }

  async setManyConnections(
    projectId: string,
    body: SetManyConnections,
    query: DeleteQuery,
  ): Promise<ConnectionSetManyView> {
    return callCore('POST', ['project-service', projectId, 'connections', 'set-many'], { body, query });
  }

  async revokeAllConnections(
    projectId: string,
    body: RevokeAllConnections,
    query: DeleteQuery,
  ): Promise<ConnectionRevokeAllView> {
    return callCore('POST', ['project-service', projectId, 'connections', 'revoke-all'], { body, query });
  }

  async grantAllConnections(
    projectId: string,
    body: GrantAllConnections,
  ): Promise<ConnectionGrantAllView> {
    return callCore('POST', ['project-service', projectId, 'connections', 'grant-all'], { body });
  }

  async deleteConnection(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'connections', id], { query });
  }

  async getConnection(projectId: string, id: string): Promise<ConnectionView> {
    return callCore('GET', ['project-service', projectId, 'connections', id]);
  }

  async canDeleteConnection(
    projectId: string,
    id: string,
  ): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'connections', id, 'can-delete']);
  }
}
