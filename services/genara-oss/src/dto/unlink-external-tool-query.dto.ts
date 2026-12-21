import { IsString, IsOptional } from 'class-validator';


export class UnlinkExternalToolQuery {
  @IsString()
  @IsOptional()
  endpointKey?: string;
}