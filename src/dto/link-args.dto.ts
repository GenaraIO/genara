import { IsString, IsArray, IsOptional } from 'class-validator';


export class LinkArgs {
  @IsString()
  projectId: string;
  @IsString()
  @IsArray()
  @IsOptional()
  serviceIds?: string[];
}