import { IsString, IsArray, ValidateIf, IsObject, ValidateNested } from 'class-validator';
import { DeclarationPreviewSpec } from './declaration-preview-spec.dto';
import { Type } from 'class-transformer';


export class DeclarationStyleContribution {
  @IsString()
  id: string;
  @IsString()
  label: string;
  @IsString()
  description: string;
  @IsString()
  badge: string;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  imports?: string[];
  @Type(() => DeclarationPreviewSpec)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  preview?: DeclarationPreviewSpec;
}