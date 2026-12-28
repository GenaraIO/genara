import { IsString, ValidateIf } from 'class-validator';


export class PluginElement {
  @IsString()
  type: string;
  @IsString()
  id: string;
  @ValidateIf((_object, value) => value !== undefined)
  config?: unknown;
}