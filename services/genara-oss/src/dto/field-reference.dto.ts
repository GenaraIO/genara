import { IsString } from 'class-validator';


export class FieldReference {
  @IsString()
  kind: string;
  @IsString()
  targetId: string;
}