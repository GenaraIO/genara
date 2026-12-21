import { IsArray } from 'class-validator';


export class ImportVariables {
  @IsArray()
  variables: unknown[];
}