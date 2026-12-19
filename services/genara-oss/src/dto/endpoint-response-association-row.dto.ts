import { IsString, IsInt, IsBoolean } from 'class-validator';


export class EndpointResponseAssociationRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsInt()
  httpStatusCode: number;
  @IsString()
  endpointId: string;
  @IsString()
  dataTypeId: string;
  @IsBoolean()
  isArray: boolean;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}