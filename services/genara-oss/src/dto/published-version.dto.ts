import { IsString, ValidateIf } from 'class-validator';


export class PublishedVersion {
  @IsString()
  artifactId: string;
  @IsString()
  version: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  artifactHash?: string;
  @IsString()
  outputFingerprint: string;
  @IsString()
  publishedAt: string;
}