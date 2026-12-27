import { IsBoolean, IsDate, IsString, IsOptional, IsInt } from 'class-validator';
import { Type } from 'class-transformer';


export class EndpointViewResponseDataType {
  @IsBoolean()
  isPredefinedDataType: boolean;
  @IsBoolean()
  isArray: boolean;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
  @IsString()
  @IsOptional()
  dataTypeId?: string | null;
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  endpointId: string;
  @IsInt()
  httpStatusCode: number;
}