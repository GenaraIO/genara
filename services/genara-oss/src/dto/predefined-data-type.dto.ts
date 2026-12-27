import { IsString, ValidateIf, IsInt, IsDate } from 'class-validator';
import { Type } from 'class-transformer';


export class PredefinedDataType {
  @IsString()
  name: string;
  @IsString()
  label: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  programmingLanguage: string;
  @IsInt()
  sortOrder: number;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}