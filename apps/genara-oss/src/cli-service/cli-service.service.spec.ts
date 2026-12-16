import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { CliServiceService } from './cli-service.service';

describe('CliServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(CliServiceService)).toBeInstanceOf(CliServiceService);
  });
});
