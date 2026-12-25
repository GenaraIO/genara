import { IsString, IsOptional } from 'class-validator';


export class UpdateFunction {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  serviceId?: string;
  @IsString()
  @IsOptional()
  inputDataTypeId?: string;
  @IsString()
  @IsOptional()
  outputDataTypeId?: string;
}