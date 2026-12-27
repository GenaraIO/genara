import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import { CollectionView } from '../../dto/collection-view.dto';
import { CreateCollection } from '../../dto/create-collection.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { ReplaceCollection } from '../../dto/replace-collection.dto';
import { CollectionsService } from './collections.service';

@Controller('project-service')
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @Get('/:projectId/collections')
  listCollections(
    @Param('projectId') projectId: string,
  ): Promise<CollectionView[]> {
    return this.collections.listCollections(projectId);
  }

  @Post('/:projectId/collections')
  createCollection(
    @Param('projectId') projectId: string,
    @Body() body: CreateCollection,
  ): Promise<CollectionView> {
    return this.collections.createCollection(projectId, body);
  }

  @Put('/:projectId/collections/:id')
  replaceCollection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: ReplaceCollection,
  ): Promise<CollectionView> {
    return this.collections.replaceCollection(projectId, id, body);
  }

  @Delete('/:projectId/collections/:id')
  deleteCollection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<CollectionView> {
    return this.collections.deleteCollection(projectId, id, query);
  }

  @Get('/:projectId/collections/:id')
  getCollection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CollectionView> {
    return this.collections.getCollection(projectId, id);
  }

  @Get('/:projectId/collections/:id/can-delete')
  canDeleteCollection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.collections.canDeleteCollection(projectId, id);
  }
}
