import { IsString, IsOptional } from 'class-validator';


export class PublishArtifact {
  @IsString()
  version: string;
  manifest: unknown;
  @IsOptional()
  bundle?: unknown;
  @IsOptional()
  compatibility?: unknown;
}