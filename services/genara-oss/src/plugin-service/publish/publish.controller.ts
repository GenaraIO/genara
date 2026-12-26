import { Body, Controller, Post } from '@nestjs/common';

import { PublishArtifact } from '../../dto/publish-artifact.dto';
import { PublishedVersion } from '../../dto/published-version.dto';
import { PublishService } from './publish.service';

@Controller('plugin-service')
export class PublishController {
  constructor(private readonly publish: PublishService) {}

  @Post('/publish')
  publish2(@Body() body: PublishArtifact): Promise<PublishedVersion> {
    return this.publish.publish2(body);
  }
}
