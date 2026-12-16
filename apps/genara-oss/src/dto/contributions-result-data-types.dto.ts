import { IsString, IsOptional } from 'class-validator';


export class ContributionsResultDataTypes {
  @IsString()
  id: string;
  @IsString()
  label: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  semantics: string;
  mappings: unknown;
  @IsString()
  source: string;
}