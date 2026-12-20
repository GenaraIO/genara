import { IsString, IsArray, IsOptional } from 'class-validator';


export class ContributionsResultDeclarations {
  @IsString()
  strategy: string;
  @IsString()
  header: string;
  @IsString()
  footer: string;
  @IsString()
  fieldLine: string;
  @IsString()
  emptyBody: string;
  @IsString()
  @IsArray()
  @IsOptional()
  imports?: string[];
  @IsString()
  @IsOptional()
  annotationImport?: string;
  @IsString()
  @IsOptional()
  optionalMarker?: string;
  @IsString()
  @IsOptional()
  arrayTemplate?: string;
  @IsString()
  @IsOptional()
  optionalTemplate?: string;
  @IsString()
  @IsOptional()
  arrayAnnotation?: string;
  @IsString()
  @IsOptional()
  optionalAnnotation?: string;
  @IsString()
  id: string;
  @IsString()
  @IsArray()
  serviceIds: string[];
}