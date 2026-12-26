import { IsString } from 'class-validator';


export class RuleSetUsageView {
  @IsString()
  fieldId: string;
  @IsString()
  fieldName: string;
  @IsString()
  dataTypeId: string;
  @IsString()
  dataTypeName: string;
}