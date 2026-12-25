import { UiServiceController } from './ui-service.controller';

describe('UiServiceController', () => {
  it('serveWebsite hands the request to the service', async () => {
    const service = { serveWebsite: jest.fn().mockResolvedValue(undefined) };
    const controller = new UiServiceController(service as never);
    await controller.serveWebsite();
    expect(service.serveWebsite).toHaveBeenCalledTimes(1);
  });

  it('showConnections hands the request to the service', async () => {
    const service = { showConnections: jest.fn().mockResolvedValue(undefined) };
    const controller = new UiServiceController(service as never);
    await controller.showConnections();
    expect(service.showConnections).toHaveBeenCalledTimes(1);
  });

  it('showConnectionsAccess hands the request to the service', async () => {
    const service = { showConnectionsAccess: jest.fn().mockResolvedValue(undefined) };
    const controller = new UiServiceController(service as never);
    await controller.showConnectionsAccess();
    expect(service.showConnectionsAccess).toHaveBeenCalledTimes(1);
  });

  it('showWorkloadConnections hands the request to the service', async () => {
    const service = { showWorkloadConnections: jest.fn().mockResolvedValue(undefined) };
    const controller = new UiServiceController(service as never);
    await controller.showWorkloadConnections();
    expect(service.showWorkloadConnections).toHaveBeenCalledTimes(1);
  });
});
