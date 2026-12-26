import { IsArray, ValidateIf, IsObject, ValidateNested } from 'class-validator';
import { DeclarationStyleContribution } from './declaration-style-contribution.dto';
import { Type } from 'class-transformer';
import { DataTypeContribution } from './data-type-contribution.dto';
import { ModelDeclarationContribution } from './model-declaration-contribution.dto';


export class PluginContributes {
  @Type(() => DeclarationStyleContribution)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  declarationStyles?: DeclarationStyleContribution[];
  @Type(() => DataTypeContribution)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  dataTypes?: DataTypeContribution[];
  @ValidateIf((_object, value) => value !== undefined)
  typeMappings?: unknown;
  @Type(() => ModelDeclarationContribution)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  modelDeclaration?: ModelDeclarationContribution;
}