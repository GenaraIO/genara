import { IsArray, IsObject, ValidateNested, IsString } from 'class-validator';
import { PluginContributionEntry } from './plugin-contribution-entry.dto';
import { Type } from 'class-transformer';
import { ContributionsResultDataTypes } from './contributions-result-data-types.dto';
import { ContributionsResultDeclarations } from './contributions-result-declarations.dto';


export class ContributionsResult {
  @Type(() => PluginContributionEntry)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  plugins: PluginContributionEntry[];
  @IsString({ each: true })
  @IsArray()
  removePaths: string[];
  @Type(() => ContributionsResultDataTypes)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  dataTypes: ContributionsResultDataTypes[];
  typeMappings: unknown;
  @Type(() => ContributionsResultDeclarations)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  declarations: ContributionsResultDeclarations[];
  @IsString({ each: true })
  @IsArray()
  enabledPluginIds: string[];
}