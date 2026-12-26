import { IsString, ValidateIf } from 'class-validator';


export class ContributionsResultDataTypes {
  @IsString()
  id: string;
  @IsString()
  label: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  semantics: string;
  mappings: unknown;
  @IsString()
  source: string;
}