import { IsString, IsNumber, IsBoolean, ValidateIf } from 'class-validator';


export class UpdateEndpointResponseDataTypes {
  @IsString()
  dataTypeId: string;
  @IsNumber()
  httpStatusCode: number;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  isArray?: boolean;
}