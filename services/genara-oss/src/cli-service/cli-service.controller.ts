import { Body, Controller, Post } from '@nestjs/common';
import { InitArgs } from '../dto/init-args.dto';
import { LinkArgs } from '../dto/link-args.dto';
import { LoginArgs } from '../dto/login-args.dto';
import { PluginDevArgs } from '../dto/plugin-dev-args.dto';
import { PluginPackArgs } from '../dto/plugin-pack-args.dto';
import { PluginTrustArgs } from '../dto/plugin-trust-args.dto';
import { PublishArgs } from '../dto/publish-args.dto';
import { RenderArgs } from '../dto/render-args.dto';
import { ServeArgs } from '../dto/serve-args.dto';
import { CliServiceService } from './cli-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('cli-service')
export class CliServiceController {
  constructor(private readonly service: CliServiceService) {}

  @Post('/init')
  genaraInit(@Body() body: InitArgs): Promise<void> {
    return this.service.genaraInit(body);
  }

  @Post('/link')
  genaraLink(@Body() body: LinkArgs): Promise<void> {
    return this.service.genaraLink(body);
  }

  @Post('/login')
  genaraLogin(@Body() body: LoginArgs): Promise<void> {
    return this.service.genaraLogin(body);
  }

  @Post('/plugin/dev')
  genaraPluginDev(@Body() body: PluginDevArgs): Promise<void> {
    return this.service.genaraPluginDev(body);
  }

  @Post('/plugin/pack')
  genaraPluginPack(@Body() body: PluginPackArgs): Promise<void> {
    return this.service.genaraPluginPack(body);
  }

  @Post('/plugin/trust')
  genaraPluginTrust(@Body() body: PluginTrustArgs): Promise<void> {
    return this.service.genaraPluginTrust(body);
  }

  @Post('/publish')
  genaraPublish(@Body() body: PublishArgs): Promise<void> {
    return this.service.genaraPublish(body);
  }

  @Post('/render')
  genaraRender(@Body() body: RenderArgs): Promise<void> {
    return this.service.genaraRender(body);
  }

  @Post('/run')
  genaraRun(): Promise<void> {
    return this.service.genaraRun();
  }

  @Post('/serve')
  genaraServe(@Body() body: ServeArgs): Promise<void> {
    return this.service.genaraServe(body);
  }

  @Post('/watch')
  genaraWatch(): Promise<void> {
    return this.service.genaraWatch();
  }
}
