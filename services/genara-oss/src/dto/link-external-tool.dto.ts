import { IsString, IsOptional } from 'class-validator';


export class LinkExternalTool {
  @IsString()
  serviceId: string;
  @IsString()
  @IsOptional()
  endpointKey?: string;
}