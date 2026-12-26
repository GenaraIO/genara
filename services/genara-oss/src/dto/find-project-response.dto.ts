import { IsArray, IsObject, ValidateNested, IsNumber } from 'class-validator';
import { FindProjectResponseData } from './find-project-response-data.dto';
import { Type } from 'class-transformer';


export class FindProjectResponse {
  @Type(() => FindProjectResponseData)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  data: FindProjectResponseData[];
  @IsNumber()
  total: number;
  @IsNumber()
  page: number;
  @IsNumber()
  limit: number;
}