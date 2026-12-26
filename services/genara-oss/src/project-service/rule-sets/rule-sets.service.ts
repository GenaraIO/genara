import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { AttachRuleSetFields } from '../../dto/attach-rule-set-fields.dto';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateRuleSet } from '../../dto/create-rule-set.dto';
import type { RuleSetFieldsView } from '../../dto/rule-set-fields-view.dto';
import type { RuleSetView } from '../../dto/rule-set-view.dto';
import type { UpdateRuleSet } from '../../dto/update-rule-set.dto';
import { RecordService } from '../../history-service/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class RuleSetsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listRuleSets(projectId: string): Promise<RuleSetView[]> {
    return callCore('GET', ['project-service', projectId, 'rule-sets']);
  }

  async createRuleSet(
    projectId: string,
    body: CreateRuleSet,
  ): Promise<RuleSetView> {
    return callCore('POST', ['project-service', projectId, 'rule-sets'], { body });
  }

  async getRuleSet(projectId: string, id: string): Promise<RuleSetView> {
    return callCore('GET', ['project-service', projectId, 'rule-sets', id]);
  }

  async deleteRuleSet(projectId: string, id: string): Promise<string> {
    return callCore('DELETE', ['project-service', projectId, 'rule-sets', id]);
  }

  async updateRuleSet(
    projectId: string,
    id: string,
    body: UpdateRuleSet,
  ): Promise<RuleSetView> {
    return callCore('PATCH', ['project-service', projectId, 'rule-sets', id], { body });
  }

  async canDeleteRuleSet(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'rule-sets', id, 'can-delete']);
  }

  async attachRuleSetFields(
    projectId: string,
    id: string,
    body: AttachRuleSetFields,
  ): Promise<RuleSetFieldsView> {
    return callCore('POST', ['project-service', projectId, 'rule-sets', id, 'fields'], { body });
  }

  async detachRuleSetField(
    projectId: string,
    id: string,
    fieldId: string,
  ): Promise<RuleSetFieldsView> {
    return callCore('DELETE', ['project-service', projectId, 'rule-sets', id, 'fields', fieldId]);
  }
}
