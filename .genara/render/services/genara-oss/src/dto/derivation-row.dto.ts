import { IsString } from 'class-validator';


export class DerivationRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  dataTypeId: string;
  @IsString()
  baseDataTypeId: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}