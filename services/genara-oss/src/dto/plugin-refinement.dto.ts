import { IsString } from 'class-validator';


export class PluginRefinement {
  @IsString()
  fieldId: string;
  @IsString()
  type: string;
}