import { IsString, IsArray } from 'class-validator';


export class DesignHintForeignKey {
  @IsString({ each: true })
  @IsArray()
  columnIds: string[];
  @IsString()
  targetTableId: string;
}