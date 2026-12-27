import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import { CreateEnum } from '../../dto/create-enum.dto';
import { EnumView } from '../../dto/enum-view.dto';
import { UpdateEnum } from '../../dto/update-enum.dto';
import { EnumsService } from './enums.service';

@Controller('project-service')
export class EnumsController {
  constructor(private readonly enums: EnumsService) {}

  @Get('/:projectId/enums')
  listEnums(@Param('projectId') projectId: string): Promise<EnumView[]> {
    return this.enums.listEnums(projectId);
  }

  @Post('/:projectId/enums')
  createEnum(
    @Param('projectId') projectId: string,
    @Body() body: CreateEnum,
  ): Promise<EnumView> {
    return this.enums.createEnum(projectId, body);
  }

  @Get('/:projectId/enums/:id')
  getEnum(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<EnumView> {
    return this.enums.getEnum(projectId, id);
  }

  @Delete('/:projectId/enums/:id')
  deleteEnum(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<EnumView> {
    return this.enums.deleteEnum(projectId, id);
  }

  @Patch('/:projectId/enums/:id')
  updateEnum(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateEnum,
  ): Promise<EnumView> {
    return this.enums.updateEnum(projectId, id, body);
  }

  @Get('/:projectId/enums/:id/can-delete')
  canDeleteEnum(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.enums.canDeleteEnum(projectId, id);
  }
}
