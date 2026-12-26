import { IsString, IsArray } from 'class-validator';


export class AttachRuleSetFields {
  @IsString({ each: true })
  @IsArray()
  fieldIds: string[];
}