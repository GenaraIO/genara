import { IsString, ValidateIf, IsArray } from 'class-validator';


export class DesignHintDraft {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  id?: string;
  @IsString()
  name: string;
  @IsArray()
  columns: unknown[];
  @IsArray()
  foreignKeys: unknown[];
}