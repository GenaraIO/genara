import { IsString, IsOptional } from 'class-validator';


export class PluginRule {
  @IsString()
  id: string;
  @IsString()
  label: string;
  @IsString()
  description: string;
  @IsString()
  default: string;
  @IsString()
  @IsOptional()
  docsUrl?: string;
}