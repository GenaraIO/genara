import { IsString, IsOptional, IsBoolean, IsInt } from 'class-validator';


export class AccessControlFilter {
  @IsString()
  @IsOptional()
  actorType?: string;
  @IsString()
  @IsOptional()
  actorRef?: string;
  @IsString()
  @IsOptional()
  endpointId?: string;
  @IsString()
  @IsOptional()
  serviceId?: string;
  @IsString()
  @IsOptional()
  method?: string;
  @IsString()
  @IsOptional()
  path?: string;
  @IsBoolean()
  @IsOptional()
  allowed?: boolean;
  @IsInt()
  @IsOptional()
  limit?: number;
  @IsInt()
  @IsOptional()
  offset?: number;
  @IsBoolean()
  @IsOptional()
  excludeDescription?: boolean;
}