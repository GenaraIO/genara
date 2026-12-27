import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { FieldConstraints } from './field-constraints.dto';
import { Type } from 'class-transformer';


export class UpdateRuleSet {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  fieldType?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  suggestFor?: string[];
  @Type(() => FieldConstraints)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  constraints?: FieldConstraints;
}