import { IsString, IsOptional } from 'class-validator';


export class CreateDataTypeDeclaration {
  @IsString()
  kind: string;
  @IsString()
  style: string;
  @IsString()
  @IsOptional()
  pluginId?: string;
}