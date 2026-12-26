import { IsString, ValidateIf } from 'class-validator';


export class UpdateDataTypeDeclaration {
  @IsString()
  kind: string;
  @IsString()
  style: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pluginId?: string;
}