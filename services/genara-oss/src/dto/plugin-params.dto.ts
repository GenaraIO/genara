import { IsString } from 'class-validator';


export class PluginParams {
  @IsString()
  projectId: string;
  @IsString()
  namespace: string;
  @IsString()
  name: string;
}