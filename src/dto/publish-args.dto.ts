import { IsString, IsOptional } from 'class-validator';


export class PublishArgs {
  @IsString()
  @IsOptional()
  catalogDir?: string;
}