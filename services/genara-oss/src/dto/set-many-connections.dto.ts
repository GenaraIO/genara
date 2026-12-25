import { IsArray, IsOptional, IsString } from 'class-validator';


export class SetManyConnections {
  @IsArray()
  @IsOptional()
  set?: unknown[];
  @IsString()
  @IsArray()
  @IsOptional()
  remove?: string[];
}