import { IsString, ValidateIf } from 'class-validator';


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
  @ValidateIf((_object, value) => value !== undefined)
  docsUrl?: string;
}