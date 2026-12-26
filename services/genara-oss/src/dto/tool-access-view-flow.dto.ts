import { IsString } from 'class-validator';


export class ToolAccessViewFlow {
  @IsString()
  id: string;
  @IsString()
  name: string;
}