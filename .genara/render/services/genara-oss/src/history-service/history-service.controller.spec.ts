import { HistoryServiceController } from './history-service.controller';

describe('HistoryServiceController', () => {
  it('changesStream hands the request to the service', async () => {
    const service = { changesStream: jest.fn().mockResolvedValue(undefined) };
    const controller = new HistoryServiceController(service as never);
    await controller.changesStream();
    expect(service.changesStream).toHaveBeenCalledTimes(1);
  });

  it('listFeed hands the request to the service', async () => {
    const service = { listFeed: jest.fn().mockResolvedValue(undefined) };
    const controller = new HistoryServiceController(service as never);
    await controller.listFeed({} as never);
    expect(service.listFeed).toHaveBeenCalledTimes(1);
  });

  it('restore hands the request to the service', async () => {
    const service = { restore: jest.fn().mockResolvedValue(undefined) };
    const controller = new HistoryServiceController(service as never);
    await controller.restore({} as never, {} as never);
    expect(service.restore).toHaveBeenCalledTimes(1);
  });
});
