import { IsString } from 'class-validator';


export class AccessViewFlow {
  @IsString()
  id: string;
  @IsString()
  name: string;
}