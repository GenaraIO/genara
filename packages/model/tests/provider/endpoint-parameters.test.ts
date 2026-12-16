import { describe, it, expect, beforeEach } from "bun:test";
import {
  ProjectSpecificationAPI,
  ParameterLocation,
  parameterLocationFields,
} from "@/index.js";
import { freshAPI, mkEndpoint } from "./test-helpers.js";

describe("EndpointProvider parameter datatype queries", () => {
  let api: ProjectSpecificationAPI;
  const EP1 = "ep-1";
  const EP2 = "ep-2";

  beforeEach(() => {
    api = freshAPI();
    api.endpointProvider.add(EP1, mkEndpoint("Get User", "svc-1", "GET"));
    api.endpointProvider.add(EP2, mkEndpoint("List Users", "svc-1", "GET"));
  });

  it("findByParameterLocation returns endpoints with a datatype at that location", () => {
    api.endpointProvider.get(EP1)[
      parameterLocationFields[ParameterLocation.Query]
    ] = "dt-q";
    api.endpointProvider.get(EP2)[
      parameterLocationFields[ParameterLocation.Path]
    ] = "dt-p";
    const queryEndpoints = api.endpointProvider.findByParameterLocation(
      ParameterLocation.Query,
    );
    expect(Object.keys(queryEndpoints)).toEqual([EP1]);
    const pathEndpoints = api.endpointProvider.findByParameterLocation(
      ParameterLocation.Path,
    );
    expect(Object.keys(pathEndpoints)).toEqual([EP2]);
  });

  it("findByParameterLocation returns empty when no endpoint uses the location", () => {
    expect(
      Object.keys(
        api.endpointProvider.findByParameterLocation(ParameterLocation.Body),
      ),
    ).toHaveLength(0);
  });

  it("findByParameterDataType returns endpoints referencing a datatype at any location", () => {
    api.endpointProvider.get(EP1)[
      parameterLocationFields[ParameterLocation.Query]
    ] = "dt-shared";
    api.endpointProvider.get(EP2)[
      parameterLocationFields[ParameterLocation.Body]
    ] = "dt-shared";
    const result = api.endpointProvider.findByParameterDataType("dt-shared");
    expect(Object.keys(result).sort()).toEqual([EP1, EP2]);
  });

  it("findByParameterDataType matches an endpoint only once across locations", () => {
    api.endpointProvider.get(EP1)[
      parameterLocationFields[ParameterLocation.Query]
    ] = "dt-x";
    api.endpointProvider.get(EP1)[
      parameterLocationFields[ParameterLocation.Header]
    ] = "dt-x";
    const result = api.endpointProvider.findByParameterDataType("dt-x");
    expect(Object.keys(result)).toEqual([EP1]);
  });

  it("findByParameterDataType returns empty when no endpoint references the datatype", () => {
    expect(
      Object.keys(api.endpointProvider.findByParameterDataType("dt-none")),
    ).toHaveLength(0);
  });
});
