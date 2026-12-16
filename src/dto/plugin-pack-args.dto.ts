import { IsString, IsOptional } from 'class-validator';


export class PluginPackArgs {
  @IsString()
  @IsOptional()
  dir?: string;
  @IsString()
  @IsOptional()
  out?: string;
}