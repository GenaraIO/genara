import { IsString, ValidateIf, IsArray, IsDate } from 'class-validator';
import { Type } from 'class-transformer';


export class WorkloadView {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}