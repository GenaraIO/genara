import { IsString, ValidateIf } from 'class-validator';


export class CreateDataTypeDeclaration {
  @IsString()
  kind: string;
  @IsString()
  style: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pluginId?: string;
}