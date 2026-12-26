import { IsString, ValidateIf } from 'class-validator';


export class CreateEvent {
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  payloadDataTypeId: string;
}