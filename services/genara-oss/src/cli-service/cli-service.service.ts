import { Injectable, Inject, forwardRef, NotImplementedException } from '@nestjs/common';
import type { Flags } from '../../../../packages/cli-kit/src/output';
import { InitArgs } from '../dto/init-args.dto';
import { LinkArgs } from '../dto/link-args.dto';
import { LoginArgs } from '../dto/login-args.dto';
import { PluginDevArgs } from '../dto/plugin-dev-args.dto';
import { PluginPackArgs } from '../dto/plugin-pack-args.dto';
import { PluginTrustArgs } from '../dto/plugin-trust-args.dto';
import { PublishArgs } from '../dto/publish-args.dto';
import { RenderArgs } from '../dto/render-args.dto';
import { ServeArgs } from '../dto/serve-args.dto';
import { HistoryServiceService } from '../history-service/history-service.service';
import { PluginServiceService } from '../plugin-service/plugin-service.service';
import { ProjectServiceService } from '../project-service/project-service.service';
import { UiServiceService } from '../ui-service/ui-service.service';

type Relation<T> = T;

// The commands run in the `genara` command line and its extensions, each its own npm package: the web app carries none of them.
const run = async (command: string, body: unknown): Promise<void> => {
  void body;
  throw new NotImplementedException(`genara ${command} runs on the command line only: \`genara ${command} --help\` says which extension brings it.`);
};

@Injectable()
export class CliServiceService {
  constructor(
    @Inject(forwardRef(() => HistoryServiceService)) private readonly historyService: Relation<HistoryServiceService>,
    @Inject(forwardRef(() => PluginServiceService)) private readonly pluginService: Relation<PluginServiceService>,
    @Inject(forwardRef(() => ProjectServiceService)) private readonly projectService: Relation<ProjectServiceService>,
    @Inject(forwardRef(() => UiServiceService)) private readonly uiService: Relation<UiServiceService>,
  ) {}

  async genaraInit(body: InitArgs): Promise<void> {
    return run('init', body);
  }

  async genaraLink(body: LinkArgs): Promise<void> {
    return run('link', body);
  }

  async genaraLogin(body: LoginArgs): Promise<void> {
    return run('login', body);
  }

  async genaraPluginDev(body: PluginDevArgs): Promise<void> {
    return run('plugin dev', body);
  }

  async genaraPluginPack(body: PluginPackArgs): Promise<void> {
    return run('plugin pack', body);
  }

  async genaraPluginTrust(body: PluginTrustArgs): Promise<void> {
    return run('plugin trust', body);
  }

  async genaraPublish(body: PublishArgs): Promise<void> {
    return run('publish', body);
  }

  async genaraRender(body: RenderArgs): Promise<void> {
    return run('render', body);
  }

  async genaraRun(body: Flags = {}): Promise<void> {
    return run('run', body);
  }

  async genaraServe(body: ServeArgs): Promise<void> {
    void body;
    return run('serve', body);
  }

  async genaraWatch(body: Flags = {}): Promise<void> {
    return run('watch', body);
  }
}
