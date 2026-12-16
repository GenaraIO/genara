import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { McpServiceService } from './mcp-service.service';

describe('McpServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(McpServiceService)).toBeInstanceOf(McpServiceService);
  });
});
