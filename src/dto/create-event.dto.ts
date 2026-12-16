import { IsString, IsOptional } from 'class-validator';


export class CreateEvent {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  payloadDataTypeId: string;
}