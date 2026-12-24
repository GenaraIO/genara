import { IsString, IsOptional } from 'class-validator';


export class CreateFunction {
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  serviceId: string;
  @IsString()
  @IsOptional()
  inputDataTypeId?: string;
  @IsString()
  @IsOptional()
  outputDataTypeId?: string;
}