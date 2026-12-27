import { IsString, ValidateIf, IsDate } from 'class-validator';
import { Type } from 'class-transformer';


export class FunctionView {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  serviceId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  inputDataTypeId: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  outputDataTypeId: string | null;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}