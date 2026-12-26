import { IsString, ValidateIf } from 'class-validator';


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
  @ValidateIf((_object, value) => value !== undefined)
  overrideValue?: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}