import { IsInt, IsArray, IsObject, ValidateNested } from 'class-validator';
import { VariableImportViewVariable } from './variable-import-view-variable.dto';
import { Type } from 'class-transformer';


export class VariableImportView {
  @IsInt()
  created: number;
  @IsInt()
  updated: number;
  @Type(() => VariableImportViewVariable)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  variables: VariableImportViewVariable[];
}