import { IsString, IsOptional, IsArray } from 'class-validator';


export class UpdateRuleSet {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  fieldType?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsOptional()
  constraints?: unknown;
  @IsString()
  @IsArray()
  @IsOptional()
  suggestFor?: string[];
}