import { IsString, IsOptional } from 'class-validator';


export class CreateEndpointResponseBody {
  @IsString()
  @IsOptional()
  dataTypeId?: string;
}