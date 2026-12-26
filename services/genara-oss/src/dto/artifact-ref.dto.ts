import { IsString } from 'class-validator';


export class ArtifactRef {
  @IsString()
  version: string;
  @IsString()
  namespaceId: string;
  @IsString()
  name: string;
}