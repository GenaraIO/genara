import { IsString, IsOptional, IsArray } from 'class-validator';


export class DesignHintDraft {
  @IsString()
  @IsOptional()
  id?: string;
  @IsString()
  name: string;
  @IsArray()
  columns: unknown[];
  @IsArray()
  foreignKeys: unknown[];
}