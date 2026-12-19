import { IsString, IsOptional } from 'class-validator';


export class UpdateEvent {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  payloadDataTypeId?: string;
}