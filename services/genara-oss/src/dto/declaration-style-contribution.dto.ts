import { IsString, IsArray, IsOptional } from 'class-validator';
import { DeclarationPreviewSpec } from './declaration-preview-spec.dto';


export class DeclarationStyleContribution {
  @IsString()
  id: string;
  @IsString()
  label: string;
  @IsString()
  description: string;
  @IsString()
  badge: string;
  @IsString()
  @IsArray()
  @IsOptional()
  imports?: string[];
  @IsOptional()
  preview?: DeclarationPreviewSpec;
}