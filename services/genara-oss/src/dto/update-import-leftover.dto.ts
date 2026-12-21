import { IsString } from 'class-validator';


export class UpdateImportLeftover {
  @IsString()
  status: string;
}