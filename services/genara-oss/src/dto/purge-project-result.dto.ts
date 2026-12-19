import { IsNumber } from 'class-validator';


export class PurgeProjectResult {
  @IsNumber()
  deletedFeedEntries: number;
  @IsNumber()
  deletedVersions: number;
}