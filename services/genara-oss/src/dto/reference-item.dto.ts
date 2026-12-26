import { IsString } from 'class-validator';


export class ReferenceItem {
  @IsString()
  id: string;
  @IsString()
  label: string;
}