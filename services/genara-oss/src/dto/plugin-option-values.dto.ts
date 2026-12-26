import { IsString, ValidateIf } from 'class-validator';


export class PluginOptionValues {
  @IsString()
  value: string;
  @IsString()
  label: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
}