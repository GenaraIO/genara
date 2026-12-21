import { IsInt } from 'class-validator';


export class HistoryRestoreBody {
  @IsInt()
  version: number;
}