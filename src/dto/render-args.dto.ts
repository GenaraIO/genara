import { IsString, IsOptional, IsArray } from 'class-validator';


export class RenderArgs {
  @IsString()
  spec: string;
  @IsString()
  out: string;
  @IsString()
  @IsOptional()
  plugins?: string;
  @IsString()
  @IsArray()
  @IsOptional()
  archive?: string[];
  @IsString()
  @IsArray()
  @IsOptional()
  services?: string[];
}