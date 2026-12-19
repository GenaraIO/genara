import { IsString, IsOptional } from 'class-validator';


export class UpdateEndpointResponseBody {
  @IsString()
  @IsOptional()
  dataTypeId?: string;
}