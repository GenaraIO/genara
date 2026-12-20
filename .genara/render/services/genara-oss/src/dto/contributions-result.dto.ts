import { IsArray, IsString } from 'class-validator';
import { PluginContributionEntry } from './plugin-contribution-entry.dto';
import { ContributionsResultDataTypes } from './contributions-result-data-types.dto';
import { ContributionsResultDeclarations } from './contributions-result-declarations.dto';


export class ContributionsResult {
  @IsArray()
  plugins: PluginContributionEntry[];
  @IsString()
  @IsArray()
  removePaths: string[];
  @IsArray()
  dataTypes: ContributionsResultDataTypes[];
  typeMappings: unknown;
  @IsArray()
  declarations: ContributionsResultDeclarations[];
  @IsString()
  @IsArray()
  enabledPluginIds: string[];
}