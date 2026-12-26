import { IsString, ValidateIf, IsArray } from 'class-validator';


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
  @ValidateIf((_object, value) => value !== undefined)
  constraints?: unknown;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  suggestFor?: string[];
}