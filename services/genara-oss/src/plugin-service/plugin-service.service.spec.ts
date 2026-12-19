import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { PluginServiceService } from './plugin-service.service';

describe('PluginServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(PluginServiceService)).toBeInstanceOf(PluginServiceService);
  });
});
