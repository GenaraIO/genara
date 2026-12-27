import { IsString, IsInt, Min, Max } from 'class-validator';


export class CollectionIndexKey {
  @IsString()
  field: string;
  @IsInt()
  @Min(-9007199254740991)
  @Max(9007199254740991)
  direction: number;
}