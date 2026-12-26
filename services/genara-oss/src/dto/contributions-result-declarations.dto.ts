import { IsString, IsArray, ValidateIf } from 'class-validator';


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
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  imports?: string[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  annotationImport?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  optionalMarker?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  arrayTemplate?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  optionalTemplate?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  arrayAnnotation?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  optionalAnnotation?: string;
  @IsString()
  id: string;
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
}