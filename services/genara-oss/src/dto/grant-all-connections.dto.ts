import { IsString, IsOptional } from 'class-validator';


export class GrantAllConnections {
  from: unknown;
  @IsString()
  serviceId: string;
  @IsString()
  @IsOptional()
  flowId?: string;
}