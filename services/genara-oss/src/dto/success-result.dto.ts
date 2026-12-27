import { IsBoolean } from 'class-validator';


export class SuccessResult {
  @IsBoolean()
  success: boolean;
}