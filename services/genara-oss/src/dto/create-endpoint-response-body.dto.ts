import { IsString, ValidateIf } from 'class-validator';


export class CreateEndpointResponseBody {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  dataTypeId?: string;
}