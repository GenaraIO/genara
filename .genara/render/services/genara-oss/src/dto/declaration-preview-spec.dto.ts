import { IsString, IsOptional } from 'class-validator';


export class DeclarationPreviewSpec {
  @IsString()
  header: string;
  @IsString()
  footer: string;
  @IsString()
  fieldLine: string;
  typeMap: unknown;
  @IsString()
  fallbackType: string;
  @IsString()
  @IsOptional()
  arrayTemplate?: string;
  @IsString()
  @IsOptional()
  optionalTemplate?: string;
  @IsString()
  @IsOptional()
  optionalMarker?: string;
  @IsOptional()
  annotationMap?: unknown;
  @IsString()
  @IsOptional()
  optionalAnnotation?: string;
  @IsString()
  @IsOptional()
  requiredAnnotation?: string;
  @IsString()
  emptyBody: string;
}