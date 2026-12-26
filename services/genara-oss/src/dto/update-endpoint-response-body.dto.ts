import { IsString, ValidateIf } from 'class-validator';


export class UpdateEndpointResponseBody {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  dataTypeId?: string;
}