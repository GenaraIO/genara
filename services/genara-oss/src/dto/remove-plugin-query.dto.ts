import { IsString, IsArray, ValidateIf } from 'class-validator';


export class RemovePluginQuery {
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  keep?: string[];
}