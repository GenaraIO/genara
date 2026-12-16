import { IsString, IsArray } from 'class-validator';
import { ContributedFile } from './contributed-file.dto';


export class PluginContributionEntry {
  @IsString()
  pluginId: string;
  @IsString()
  @IsArray()
  serviceIds: string[];
  @IsArray()
  files: ContributedFile[];
  @IsString()
  @IsArray()
  removePaths: string[];
  dependencies: unknown;
  devDependencies: unknown;
  scripts: unknown;
}