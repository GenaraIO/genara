import { IsString, ValidateIf } from 'class-validator';


export class EdgeView {
  @IsString()
  key: string;
  @IsString()
  connectionId: string;
  @IsString()
  fromNode: string;
  @IsString()
  toNode: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  access?: string;
}