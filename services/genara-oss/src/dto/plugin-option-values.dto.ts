import { IsString, IsOptional } from 'class-validator';


export class PluginOptionValues {
  @IsString()
  value: string;
  @IsString()
  label: string;
  @IsString()
  @IsOptional()
  description?: string;
}