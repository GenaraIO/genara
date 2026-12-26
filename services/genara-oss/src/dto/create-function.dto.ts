import { IsString, ValidateIf } from 'class-validator';


export class CreateFunction {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  serviceId: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  inputDataTypeId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  outputDataTypeId?: string;
}