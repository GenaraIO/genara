import { IsString } from 'class-validator';


export class PluginTrustArgs {
  @IsString()
  archive: string;
}