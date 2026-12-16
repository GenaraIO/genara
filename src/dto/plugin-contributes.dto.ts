import { IsArray, IsOptional } from 'class-validator';
import { DeclarationStyleContribution } from './declaration-style-contribution.dto';
import { DataTypeContribution } from './data-type-contribution.dto';
import { ModelDeclarationContribution } from './model-declaration-contribution.dto';


export class PluginContributes {
  @IsArray()
  @IsOptional()
  declarationStyles?: DeclarationStyleContribution[];
  @IsArray()
  @IsOptional()
  dataTypes?: DataTypeContribution[];
  @IsOptional()
  typeMappings?: unknown;
  @IsOptional()
  modelDeclaration?: ModelDeclarationContribution;
}