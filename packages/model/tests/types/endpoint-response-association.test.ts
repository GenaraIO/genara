import { describe, expect, it } from "bun:test";
import { EndpointResponseAssociation } from "@/types/endpoint-response-association.js";

const base = {
  createdAt: new Date(0),
  updatedAt: new Date(0),
  httpStatusCode: 204,
  endpointId: "ep_drop",
};

describe("EndpointResponseAssociation", () => {
  it("takes a response without a data type: it answers without a body (spec 12.1.0)", () => {
    expect(EndpointResponseAssociation.safeParse(base).success).toBe(true);
  });

  it("still checks the data type id when one is given", () => {
    expect(
      EndpointResponseAssociation.safeParse({ ...base, dataTypeId: "dt_user" })
        .success,
    ).toBe(true);
    expect(
      EndpointResponseAssociation.safeParse({
        ...base,
        dataTypeId: "not an id!",
      }).success,
    ).toBe(false);
  });
});
