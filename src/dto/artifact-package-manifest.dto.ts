import { IsString, IsOptional, IsArray } from 'class-validator';
import { PluginOption } from './plugin-option.dto';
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
  @IsOptional()
  docsUrl?: string;
  @IsString()
  @IsArray()
  ownedPaths: string[];
  @IsString()
  @IsOptional()
  configPathOptionKey?: string;
  @IsArray()
  options: PluginOption[];
  @IsArray()
  rules: PluginRule[];
  @IsOptional()
  contributes?: PluginContributes;
}