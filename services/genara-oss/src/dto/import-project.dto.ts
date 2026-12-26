import { IsString, ValidateIf, IsArray } from 'class-validator';


export class ImportProject {
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  architecture?: string;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  services?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  dataTypes?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  endpoints?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  variables?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  databases?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  tables?: unknown[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  plugins?: string[];
  @ValidateIf((_object, value) => value !== undefined)
  pluginScopes?: unknown;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  leftovers?: unknown[];
}