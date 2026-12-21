import { IsString, IsArray } from 'class-validator';


export class AttachRuleSetFields {
  @IsString()
  @IsArray()
  fieldIds: string[];
}