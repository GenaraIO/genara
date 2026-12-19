import { IsString } from 'class-validator';


export class CreateProcess {
  @IsString()
  name: string;
  @IsString()
  description: string;
}