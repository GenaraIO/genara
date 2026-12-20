import { IsString, IsOptional } from 'class-validator';


export class EventRecord {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
  @IsString()
  payloadDataTypeId: string;
}