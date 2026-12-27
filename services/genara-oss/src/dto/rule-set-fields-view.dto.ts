import { IsArray, IsObject, ValidateNested, IsString, ValidateIf, IsDate } from 'class-validator';
import { RuleSetUsageView } from './rule-set-usage-view.dto';
import { Type } from 'class-transformer';
import { FieldConstraints } from './field-constraints.dto';


export class RuleSetFieldsView {
  @Type(() => RuleSetUsageView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  usedBy: RuleSetUsageView[];
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  fieldType: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @Type(() => FieldConstraints)
  @IsObject()
  @ValidateNested()
  constraints: FieldConstraints;
  @IsString({ each: true })
  @IsArray()
  suggestFor: string[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}