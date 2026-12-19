import { IsString, IsOptional, IsArray, IsInt } from 'class-validator';


export class PluginDevArgs {
  @IsString()
  @IsOptional()
  dir?: string;
  @IsString()
  @IsArray()
  @IsOptional()
  with?: string[];
  @IsInt()
  @IsOptional()
  port?: number;
}