import { IsString, ValidateIf } from 'class-validator';


export class PublishArtifact {
  @IsString()
  version: string;
  manifest: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  bundle?: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  compatibility?: unknown;
}