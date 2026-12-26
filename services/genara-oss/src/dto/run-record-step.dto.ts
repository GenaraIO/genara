import { IsString, IsInt } from 'class-validator';


export class RunRecordStep {
  @IsString()
  phase: string;
  @IsInt()
  ms: number;
  @IsString()
  status: string;
}