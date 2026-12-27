import { IsArray, IsObject, ValidateNested } from 'class-validator';
import { VariableImportEntry } from './variable-import-entry.dto';
import { Type } from 'class-transformer';


export class ImportVariables {
  @Type(() => VariableImportEntry)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  variables: VariableImportEntry[];
}