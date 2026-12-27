import { IsInt } from 'class-validator';


export class ConnectionSetManyView {
  @IsInt()
  created: number;
  @IsInt()
  changed: number;
  @IsInt()
  removed: number;
}