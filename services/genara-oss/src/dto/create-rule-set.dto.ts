import { IsString, ValidateIf, IsArray } from 'class-validator';


export class CreateRuleSet {
  @IsString()
  name: string;
  @IsString()
  fieldType: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  constraints: unknown;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  suggestFor?: string[];
}