import { IsString } from 'class-validator';


export class ConnectionViewFlow {
  @IsString()
  id: string;
  @IsString()
  name: string;
}