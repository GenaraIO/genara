import { IsString, ValidateIf, IsArray } from 'class-validator';


export class PluginManifest {
  @IsString()
  id: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  vendor: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  category?: string;
  @IsString()
  description: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  docsUrl?: string;
  @ValidateIf((_object, value) => value !== undefined)
  dependencies?: unknown;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  ownedPaths?: string[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  configPathOptionKey?: string;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  options?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  rules?: unknown[];
  @ValidateIf((_object, value) => value !== undefined)
  contributes?: unknown;
}