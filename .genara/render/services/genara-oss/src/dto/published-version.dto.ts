import { IsString, IsOptional } from 'class-validator';


export class PublishedVersion {
  @IsString()
  artifactId: string;
  @IsString()
  version: string;
  @IsString()
  @IsOptional()
  artifactHash?: string;
  @IsString()
  outputFingerprint: string;
  @IsString()
  publishedAt: string;
}