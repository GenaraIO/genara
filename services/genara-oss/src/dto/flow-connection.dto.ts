import { IsString, IsOptional } from 'class-validator';


export class FlowConnection {
  @IsString()
  @IsOptional()
  connectionId?: string;
  @IsOptional()
  from?: unknown;
  @IsOptional()
  to?: unknown;
}