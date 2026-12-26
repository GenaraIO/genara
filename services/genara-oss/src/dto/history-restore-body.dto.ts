import { IsInt, Min, Max } from 'class-validator';


export class HistoryRestoreBody {
  @IsInt()
  @Min(-9007199254740991)
  @Max(9007199254740991)
  version: number;
}