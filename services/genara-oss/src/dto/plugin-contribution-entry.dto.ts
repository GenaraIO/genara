import { IsString, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ContributedFile } from './contributed-file.dto';
import { Type } from 'class-transformer';


export class PluginContributionEntry {
  @IsString()
  pluginId: string;
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
  @Type(() => ContributedFile)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  files: ContributedFile[];
  @IsString({ each: true })
  @IsArray()
  removePaths: string[];
  dependencies: unknown;
  devDependencies: unknown;
  scripts: unknown;
}