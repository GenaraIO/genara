import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { PluginOption } from './plugin-option.dto';
import { Type } from 'class-transformer';
import { PluginRule } from './plugin-rule.dto';
import { PluginContributes } from './plugin-contributes.dto';


export class ArtifactPackageManifest {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  vendor: string;
  @IsString()
  category: string;
  @IsString()
  description: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  docsUrl?: string;
  @IsString({ each: true })
  @IsArray()
  ownedPaths: string[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  configPathOptionKey?: string;
  @Type(() => PluginOption)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  options: PluginOption[];
  @Type(() => PluginRule)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  rules: PluginRule[];
  @Type(() => PluginContributes)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  contributes?: PluginContributes;
}