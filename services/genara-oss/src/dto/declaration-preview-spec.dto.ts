import { IsString, ValidateIf } from 'class-validator';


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
  @ValidateIf((_object, value) => value !== undefined)
  arrayTemplate?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  optionalTemplate?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  optionalMarker?: string;
  @ValidateIf((_object, value) => value !== undefined)
  annotationMap?: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  optionalAnnotation?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  requiredAnnotation?: string;
  @IsString()
  emptyBody: string;
}