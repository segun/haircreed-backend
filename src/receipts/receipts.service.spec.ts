jest.mock("../database/database", () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
    transact: jest.fn(),
    allocateReceiptNumber: jest.fn(),
    tx: new Proxy({}, {
      get: (_target, entity: string) => new Proxy({}, {
        get: (_entityTarget, entityId: string) => new Proxy({}, {
          get: (_chunkTarget, operation: string) => (value?: unknown) => ({
            entity,
            entityId,
            operation,
            ...(value === undefined ? {} : { value }),
          }),
        }),
      }),
    }),
  },
  id: jest.fn(),
}));

import db, { id } from "../database/database";
import { NotFoundException } from "@nestjs/common";
import { ReceiptsService } from "./receipts.service";

const database = db as any;
const generateId = id as jest.Mock;

describe("ReceiptsService", () => {
  let service: ReceiptsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ReceiptsService({} as any, {} as any, {} as any);
    database.transact.mockResolvedValue(undefined);
  });

  it.each(["DRAFT", "SENT"])("deletes a %s receipt", async (status) => {
    database.query.mockResolvedValueOnce({
      Receipts: [{ id: "receipt-1", status }],
    });

    await service.deleteReceipt("receipt-1");

    expect(database.transact).toHaveBeenCalledWith([
      expect.objectContaining({
        entity: "Receipts",
        entityId: "receipt-1",
        operation: "delete",
      }),
    ]);
  });

  it("returns not found without deleting when the receipt is absent", async () => {
    database.query.mockResolvedValueOnce({ Receipts: [] });

    await expect(service.deleteReceipt("missing")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(database.transact).not.toHaveBeenCalled();
  });

  it("uses the sequence allocator when creating a draft", async () => {
    const order = {
      id: "order-1",
      paymentStatus: "PAID",
      customer: {
        id: "customer-1",
        fullName: "Customer",
        email: "customer@example.com",
        phoneNumber: "555-0100",
      },
    };
    database.query
      .mockResolvedValueOnce({ Orders: [order] })
      .mockResolvedValueOnce({ Receipts: [] })
      .mockResolvedValueOnce({
        AppSettings: [{
          settings: {
            businessName: "Salon",
            businessAddress: "1 Main Street",
            currency: "USD",
          },
        }],
      })
      .mockResolvedValueOnce({ Receipts: [{ id: "receipt-1", receiptNumber: 18 }] });
    database.allocateReceiptNumber.mockResolvedValue(18);
    generateId.mockReturnValue("receipt-1");

    await service.resolveDraft({ orderId: "order-1", userId: "admin-1" });

    expect(database.allocateReceiptNumber).toHaveBeenCalledTimes(1);
    expect(database.transact.mock.calls[0][0][0].value.receiptNumber).toBe(18);
  });
});