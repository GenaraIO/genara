import { McpServiceController } from './mcp-service.controller';

describe('McpServiceController', () => {
  it('mcp hands the request to the service', async () => {
    const service = { mcp: jest.fn().mockResolvedValue(undefined) };
    const controller = new McpServiceController(service as never);
    await controller.mcp();
    expect(service.mcp).toHaveBeenCalledTimes(1);
  });
});
