import { IsArray, IsObject, ValidateNested, IsString } from 'class-validator';
import { RuleSetUsageView } from './rule-set-usage-view.dto';
import { Type } from 'class-transformer';


export class RuleSetFieldsView {
  @Type(() => RuleSetUsageView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  usedBy: RuleSetUsageView[];
  id: unknown;
  projectId: unknown;
  name: unknown;
  fieldType: unknown;
  description: unknown;
  constraints: unknown;
  @IsString({ each: true })
  @IsArray()
  suggestFor: string[];
  createdAt: unknown;
  updatedAt: unknown;
}