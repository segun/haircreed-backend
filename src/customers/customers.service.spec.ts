jest.mock("../database/database", () => ({
  __esModule: true,
  default: {
    deleteCustomerAddress: jest.fn(),
  },
}));

import { NotFoundException } from "@nestjs/common";
import db from "../database/database";
import { CustomersService } from "./customers.service";

describe("CustomersService.deleteAddress", () => {
  const database = db as any;
  const service = new CustomersService();

  beforeEach(() => jest.clearAllMocks());

  it("completes when the transactional delete succeeds", async () => {
    database.deleteCustomerAddress.mockResolvedValue(true);

    await expect(service.deleteAddress("customer-1", "address-1")).resolves
      .toBeUndefined();
    expect(database.deleteCustomerAddress).toHaveBeenCalledWith(
      "customer-1",
      "address-1",
    );
  });

  it("returns not found when the customer or owned address is absent", async () => {
    database.deleteCustomerAddress.mockResolvedValue(false);

    await expect(
      service.deleteAddress("customer-1", "address-2"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});