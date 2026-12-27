import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import {
  ConnectionGrantAllView,
} from '../../dto/connection-grant-all-view.dto';
import { ConnectionQuery } from '../../dto/connection-query.dto';
import {
  ConnectionRevokeAllView,
} from '../../dto/connection-revoke-all-view.dto';
import { ConnectionSetManyView } from '../../dto/connection-set-many-view.dto';
import { ConnectionView } from '../../dto/connection-view.dto';
import { CreateConnectionResult } from '../../dto/create-connection-result.dto';
import { CreateConnection } from '../../dto/create-connection.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { GrantAllConnections } from '../../dto/grant-all-connections.dto';
import { RevokeAllConnections } from '../../dto/revoke-all-connections.dto';
import { ServiceDependency } from '../../dto/service-dependency.dto';
import { SetManyConnections } from '../../dto/set-many-connections.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { ConnectionsService } from './connections.service';

@Controller('project-service')
export class ConnectionsController {
  constructor(private readonly connections: ConnectionsService) {}

  @Post('/:projectId/connections')
  @HttpCode(200)
  createConnection(
    @Param('projectId') projectId: string,
    @Body() body: CreateConnection,
  ): Promise<CreateConnectionResult> {
    return this.connections.createConnection(projectId, body);
  }

  @Get('/:projectId/connections')
  listConnections(
    @Param('projectId') projectId: string,
    @Query() query: ConnectionQuery,
  ): Promise<ConnectionView[]> {
    return this.connections.listConnections(projectId, query);
  }

  @Get('/:projectId/connections/service-dependencies')
  serviceDependencies(
    @Param('projectId') projectId: string,
  ): Promise<ServiceDependency[]> {
    return this.connections.serviceDependencies(projectId);
  }

  @Post('/:projectId/connections/set-many')
  @HttpCode(200)
  setManyConnections(
    @Param('projectId') projectId: string,
    @Body() body: SetManyConnections,
    @Query() query: DeleteQuery,
  ): Promise<ConnectionSetManyView> {
    return this.connections.setManyConnections(projectId, body, query);
  }

  @Post('/:projectId/connections/revoke-all')
  @HttpCode(200)
  revokeAllConnections(
    @Param('projectId') projectId: string,
    @Body() body: RevokeAllConnections,
    @Query() query: DeleteQuery,
  ): Promise<ConnectionRevokeAllView> {
    return this.connections.revokeAllConnections(projectId, body, query);
  }

  @Post('/:projectId/connections/grant-all')
  @HttpCode(200)
  grantAllConnections(
    @Param('projectId') projectId: string,
    @Body() body: GrantAllConnections,
  ): Promise<ConnectionGrantAllView> {
    return this.connections.grantAllConnections(projectId, body);
  }

  @Delete('/:projectId/connections/:id')
  deleteConnection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.connections.deleteConnection(projectId, id, query);
  }

  @Get('/:projectId/connections/:id')
  getConnection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<ConnectionView> {
    return this.connections.getConnection(projectId, id);
  }

  @Get('/:projectId/connections/:id/can-delete')
  canDeleteConnection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.connections.canDeleteConnection(projectId, id);
  }
}
