import { ProjectServiceController } from './project-service.controller';

describe('ProjectServiceController', () => {
  it('pluginsOverview hands the request to the service', async () => {
    const service = { pluginsOverview: jest.fn().mockResolvedValue(undefined) };
    const controller = new ProjectServiceController(service as never);
    await controller.pluginsOverview();
    expect(service.pluginsOverview).toHaveBeenCalledTimes(1);
  });

  it('updatePlugin hands the request to the service', async () => {
    const service = { updatePlugin: jest.fn().mockResolvedValue(undefined) };
    const controller = new ProjectServiceController(service as never);
    await controller.updatePlugin({} as never, {} as never);
    expect(service.updatePlugin).toHaveBeenCalledTimes(1);
  });
});
