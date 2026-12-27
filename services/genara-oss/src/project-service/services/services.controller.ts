import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import { CreateEndpoint } from '../../dto/create-endpoint.dto';
import { CreateService } from '../../dto/create-service.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { EndpointView } from '../../dto/endpoint-view.dto';
import { FlowView } from '../../dto/flow-view.dto';
import { ServiceDuplicateView } from '../../dto/service-duplicate-view.dto';
import { ServiceView } from '../../dto/service-view.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateEndpoint } from '../../dto/update-endpoint.dto';
import { UpdateService } from '../../dto/update-service.dto';
import { ServicesService } from './services.service';

@Controller('project-service')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Post('/:projectId/services')
  createService(
    @Param('projectId') projectId: string,
    @Body() body: CreateService,
  ): Promise<ServiceView> {
    return this.services.createService(projectId, body);
  }

  @Get('/:projectId/services')
  listServices(@Param('projectId') projectId: string): Promise<ServiceView[]> {
    return this.services.listServices(projectId);
  }

  @Delete('/:projectId/services/:id')
  deleteService(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.services.deleteService(projectId, id, query);
  }

  @Get('/:projectId/services/:id')
  getService(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<ServiceView> {
    return this.services.getService(projectId, id);
  }

  @Patch('/:projectId/services/:id')
  updateService(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateService,
  ): Promise<ServiceView> {
    return this.services.updateService(projectId, id, body);
  }

  @Post('/:projectId/services/:id/duplicate')
  duplicateService(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<ServiceDuplicateView> {
    return this.services.duplicateService(projectId, id);
  }

  @Get('/:projectId/services/:serviceId/endpoints')
  listEndpoints(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
  ): Promise<EndpointView[]> {
    return this.services.listEndpoints(projectId, serviceId);
  }

  @Post('/:projectId/services/:serviceId/endpoints')
  createEndpoint(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
    @Body() body: CreateEndpoint,
  ): Promise<EndpointView> {
    return this.services.createEndpoint(projectId, serviceId, body);
  }

  @Get('/:projectId/services/:id/can-delete')
  canDeleteService(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.services.canDeleteService(projectId, id);
  }

  @Delete('/:projectId/services/:serviceId/endpoints/:id')
  deleteEndpoint(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.services.deleteEndpoint(projectId, serviceId, id, query);
  }

  @Get('/:projectId/services/:serviceId/endpoints/:id')
  getEndpoint(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
  ): Promise<EndpointView> {
    return this.services.getEndpoint(projectId, serviceId, id);
  }

  @Patch('/:projectId/services/:serviceId/endpoints/:id')
  updateEndpoint(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
    @Body() body: UpdateEndpoint,
  ): Promise<EndpointView> {
    return this.services.updateEndpoint(projectId, serviceId, id, body);
  }

  @Get('/:projectId/services/:serviceId/endpoints/:id/can-delete')
  canDeleteEndpoint(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.services.canDeleteEndpoint(projectId, serviceId, id);
  }

  @Get('/:projectId/services/:serviceId/endpoints/:id/lineage')
  endpointLineage(
    @Param('projectId') projectId: string,
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
  ): Promise<FlowView[]> {
    return this.services.endpointLineage(projectId, serviceId, id);
  }
}
