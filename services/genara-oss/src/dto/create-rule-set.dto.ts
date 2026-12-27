import { IsString, ValidateIf, IsObject, ValidateNested, IsArray } from 'class-validator';
import { FieldConstraints } from './field-constraints.dto';
import { Type } from 'class-transformer';


export class CreateRuleSet {
  @IsString()
  name: string;
  @IsString()
  fieldType: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @Type(() => FieldConstraints)
  @IsObject()
  @ValidateNested()
  constraints: FieldConstraints;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  suggestFor?: string[];
}