import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateEndpoint } from '../../dto/create-endpoint.dto';
import type { CreateService } from '../../dto/create-service.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { EndpointView } from '../../dto/endpoint-view.dto';
import type { FlowView } from '../../dto/flow-view.dto';
import type { ServiceDuplicateView } from '../../dto/service-duplicate-view.dto';
import type { ServiceView } from '../../dto/service-view.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateEndpoint } from '../../dto/update-endpoint.dto';
import type { UpdateService } from '../../dto/update-service.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ServicesService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createService(
    projectId: string,
    body: CreateService,
  ): Promise<ServiceView> {
    return callCore('POST', ['project-service', projectId, 'services'], { body });
  }

  async listServices(projectId: string): Promise<ServiceView[]> {
    return callCore('GET', ['project-service', projectId, 'services']);
  }

  async deleteService(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'services', id], { query });
  }

  async getService(projectId: string, id: string): Promise<ServiceView> {
    return callCore('GET', ['project-service', projectId, 'services', id]);
  }

  async updateService(
    projectId: string,
    id: string,
    body: UpdateService,
  ): Promise<ServiceView> {
    return callCore('PATCH', ['project-service', projectId, 'services', id], { body });
  }

  async duplicateService(
    projectId: string,
    id: string,
  ): Promise<ServiceDuplicateView> {
    return callCore('POST', ['project-service', projectId, 'services', id, 'duplicate']);
  }

  async listEndpoints(
    projectId: string,
    serviceId: string,
  ): Promise<EndpointView[]> {
    return callCore('GET', ['project-service', projectId, 'services', serviceId, 'endpoints']);
  }

  async createEndpoint(
    projectId: string,
    serviceId: string,
    body: CreateEndpoint,
  ): Promise<EndpointView> {
    return callCore('POST', ['project-service', projectId, 'services', serviceId, 'endpoints'], { body });
  }

  async canDeleteService(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'services', id, 'can-delete']);
  }

  async deleteEndpoint(
    projectId: string,
    serviceId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'services', serviceId, 'endpoints', id], { query });
  }

  async getEndpoint(
    projectId: string,
    serviceId: string,
    id: string,
  ): Promise<EndpointView> {
    return callCore('GET', ['project-service', projectId, 'services', serviceId, 'endpoints', id]);
  }

  async updateEndpoint(
    projectId: string,
    serviceId: string,
    id: string,
    body: UpdateEndpoint,
  ): Promise<EndpointView> {
    return callCore('PATCH', ['project-service', projectId, 'services', serviceId, 'endpoints', id], { body });
  }

  async canDeleteEndpoint(
    projectId: string,
    serviceId: string,
    id: string,
  ): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'services', serviceId, 'endpoints', id, 'can-delete']);
  }

  async endpointLineage(
    projectId: string,
    serviceId: string,
    id: string,
  ): Promise<FlowView[]> {
    return callCore('GET', ['project-service', projectId, 'services', serviceId, 'endpoints', id, 'lineage']);
  }
}
