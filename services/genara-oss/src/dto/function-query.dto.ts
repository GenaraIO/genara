import { IsString, IsOptional } from 'class-validator';


export class FunctionQuery {
  @IsString()
  @IsOptional()
  serviceId?: string;
}