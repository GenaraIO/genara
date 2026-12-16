import { IsOptional, IsString } from 'class-validator';


export class PluginOptionValues {
  @IsString()
  value: string;
  @IsString()
  label: string;
  @IsString()
  @IsOptional()
  description?: string;
}