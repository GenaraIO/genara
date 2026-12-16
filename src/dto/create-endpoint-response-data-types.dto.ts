import { IsString, IsNumber, IsBoolean, IsOptional } from 'class-validator';


export class CreateEndpointResponseDataTypes {
  @IsString()
  dataTypeId: string;
  @IsNumber()
  httpStatusCode: number;
  @IsBoolean()
  @IsOptional()
  isArray?: boolean;
}