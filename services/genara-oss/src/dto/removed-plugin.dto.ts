import { IsString, IsArray } from 'class-validator';


export class RemovedPlugin {
  @IsString()
  pluginId: string;
  @IsString()
  version: string;
  @IsString({ each: true })
  @IsArray()
  alsoDisabled: string[];
}