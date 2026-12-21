import { IsString, IsOptional, IsArray } from 'class-validator';


export class CreateRuleSet {
  @IsString()
  name: string;
  @IsString()
  fieldType: string;
  @IsString()
  @IsOptional()
  description?: string;
  constraints: unknown;
  @IsString()
  @IsArray()
  @IsOptional()
  suggestFor?: string[];
}