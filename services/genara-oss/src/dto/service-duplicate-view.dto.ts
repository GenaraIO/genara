import { IsString, ValidateIf, IsDate } from 'class-validator';
import { Type } from 'class-transformer';


export class ServiceDuplicateView {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  baseUrl: string | null;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}