import { IsString, IsOptional } from 'class-validator';


export class VariableServiceAssociationRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  serviceId: string;
  @IsString()
  variableId: string;
  @IsString()
  @IsOptional()
  overrideValue?: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}