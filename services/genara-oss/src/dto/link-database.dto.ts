import { IsString, IsOptional } from 'class-validator';


export class LinkDatabase {
  @IsString()
  serviceId: string;
  @IsString()
  @IsOptional()
  access?: string;
}