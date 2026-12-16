import { IsString, IsOptional } from 'class-validator';


export class UpdateDataTypeDeclaration {
  @IsString()
  kind: string;
  @IsString()
  style: string;
  @IsString()
  @IsOptional()
  pluginId?: string;
}