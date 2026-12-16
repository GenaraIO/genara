import { IsNumber } from 'class-validator';


export class RestoreBody {
  @IsNumber()
  version: number;
}