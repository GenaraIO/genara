import { IsString, ValidateIf } from 'class-validator';


export class UpdateFunction {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  serviceId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  inputDataTypeId?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  outputDataTypeId?: string;
}