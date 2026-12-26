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
  @ValidateIf((_object, value) => value !== undefined)
  access?: unknown;
}