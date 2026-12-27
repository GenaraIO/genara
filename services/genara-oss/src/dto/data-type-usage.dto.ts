import { IsString, IsUUID, IsArray } from 'class-validator';


export class DataTypeUsage {
  @IsString()
  @IsUUID()
  dataTypeId: string;
  @IsString({ each: true })
  @IsArray()
  usedBy: string[];
}