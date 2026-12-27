import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';

import { AttachRuleSetFields } from '../../dto/attach-rule-set-fields.dto';
import { CanDelete } from '../../dto/can-delete.dto';
import { CreateRuleSet } from '../../dto/create-rule-set.dto';
import { RuleSetFieldsView } from '../../dto/rule-set-fields-view.dto';
import { RuleSetView } from '../../dto/rule-set-view.dto';
import { UpdateRuleSet } from '../../dto/update-rule-set.dto';
import { RuleSetsService } from './rule-sets.service';

@Controller('project-service')
export class RuleSetsController {
  constructor(private readonly ruleSets: RuleSetsService) {}

  @Get('/:projectId/rule-sets')
  listRuleSets(@Param('projectId') projectId: string): Promise<RuleSetView[]> {
    return this.ruleSets.listRuleSets(projectId);
  }

  @Post('/:projectId/rule-sets')
  createRuleSet(
    @Param('projectId') projectId: string,
    @Body() body: CreateRuleSet,
  ): Promise<RuleSetView> {
    return this.ruleSets.createRuleSet(projectId, body);
  }

  @Get('/:projectId/rule-sets/:id')
  getRuleSet(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<RuleSetView> {
    return this.ruleSets.getRuleSet(projectId, id);
  }

  @Delete('/:projectId/rule-sets/:id')
  @HttpCode(204)
  deleteRuleSet(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<void> {
    return this.ruleSets.deleteRuleSet(projectId, id);
  }

  @Patch('/:projectId/rule-sets/:id')
  updateRuleSet(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateRuleSet,
  ): Promise<RuleSetView> {
    return this.ruleSets.updateRuleSet(projectId, id, body);
  }

  @Get('/:projectId/rule-sets/:id/can-delete')
  canDeleteRuleSet(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.ruleSets.canDeleteRuleSet(projectId, id);
  }

  @Post('/:projectId/rule-sets/:id/fields')
  @HttpCode(200)
  attachRuleSetFields(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: AttachRuleSetFields,
  ): Promise<RuleSetFieldsView> {
    return this.ruleSets.attachRuleSetFields(projectId, id, body);
  }

  @Delete('/:projectId/rule-sets/:id/fields/:fieldId')
  detachRuleSetField(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Param('fieldId') fieldId: string,
  ): Promise<RuleSetFieldsView> {
    return this.ruleSets.detachRuleSetField(projectId, id, fieldId);
  }
}
