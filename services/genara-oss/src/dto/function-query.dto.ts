import { IsString, ValidateIf } from 'class-validator';


export class FunctionQuery {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  serviceId?: string;
}