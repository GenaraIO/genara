import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module';
import { HistoryServiceService } from './history-service.service';

describe('HistoryServiceService', () => {
  it('is wired into the app', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    expect(app.get(HistoryServiceService)).toBeInstanceOf(HistoryServiceService);
  });
});
