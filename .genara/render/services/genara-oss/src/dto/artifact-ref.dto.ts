import { IsString } from 'class-validator';


export class ArtifactRef {
  @IsString()
  artifactId: string;
  @IsString()
  version: string;
}