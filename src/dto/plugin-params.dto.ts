import { IsString } from 'class-validator';


export class PluginParams {
  @IsString()
  projectId: string;
  @IsString()
  pluginId: string;
}