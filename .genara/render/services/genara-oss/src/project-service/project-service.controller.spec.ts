import { ProjectServiceController } from './project-service.controller';

describe('ProjectServiceController', () => {
  it('createProject hands the request to the service', async () => {
    const service = { createProject: jest.fn().mockResolvedValue(undefined) };
    const controller = new ProjectServiceController(service as never);
    await controller.createProject({} as never);
    expect(service.createProject).toHaveBeenCalledTimes(1);
  });

  it('getProjectGraph hands the request to the service', async () => {
    const service = { getProjectGraph: jest.fn().mockResolvedValue(undefined) };
    const controller = new ProjectServiceController(service as never);
    await controller.getProjectGraph();
    expect(service.getProjectGraph).toHaveBeenCalledTimes(1);
  });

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
