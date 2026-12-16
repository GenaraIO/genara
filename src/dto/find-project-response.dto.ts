import { IsArray, IsNumber } from 'class-validator';
import { FindProjectResponseData } from './find-project-response-data.dto';


export class FindProjectResponse {
  @IsArray()
  data: FindProjectResponseData[];
  @IsNumber()
  total: number;
  @IsNumber()
  page: number;
  @IsNumber()
  limit: number;
}