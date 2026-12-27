import { IsString, ValidateIf, IsDate } from 'class-validator';
import { Type } from 'class-transformer';


export class CronJobView {
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  schedule: string;
  @IsString()
  timezone: string;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
}