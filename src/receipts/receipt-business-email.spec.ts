/** @jest-environment node */
import db from "../database/database";
import { ReceiptsService } from "./receipts.service";

describe("Receipt business email", () => {
  afterEach(() => jest.restoreAllMocks());

  it("snapshots the configured email for delivery when the address does not contain it", async () => {
    const query = jest
      .spyOn(db, "query")
      .mockResolvedValueOnce({ ReceiptDeliveryAttempts: [] })
      .mockResolvedValueOnce({
        Receipts: [
          {
            id: "r1",
            receiptNumber: 12,
            order: { paymentStatus: "PAID" },
            customer: { id: "c1" },
            sendCount: 0,
          },
        ],
      })
      .mockResolvedValueOnce({
        Customers: [{ id: "c1", fullName: "Ada", phoneNumber: "123" }],
      })
      .mockResolvedValueOnce({
        AppSettings: [{ settings: { businessEmail: "hello@haircreed.com" } }],
      });
    const transact = jest.spyOn(db, "transact").mockResolvedValue(undefined);
    const renderer = {
      render: jest.fn().mockResolvedValue(Buffer.from("%PDF")),
    };
    const mail = { send: jest.fn().mockResolvedValue(undefined) };
    const service = new ReceiptsService(
      { calculate: () => ({ lineTotals: [100], totalAmount: 100 }) } as any,
      renderer as any,
      mail as any,
    );
    await service.send("r1", "key-1", {
      userId: "u1",
      receiptDate: Date.now(),
      businessName: "HairCreed",
      businessAddress: "Lekki",
      customerId: "c1",
      recipientEmail: "ada@example.com",
      currency: "₦",
      lineItems: [
        {
          id: "line",
          description: "Wig",
          quantity: 1,
          amount: 100,
          discount: 0,
        },
      ],
    });
    expect(query).toHaveBeenCalledTimes(4);
    expect(renderer.render.mock.calls[0][0].businessAddress).toBe(
      "Lekki\nhello@haircreed.com",
    );
    const receiptUpdate = (transact.mock.calls[1][0] as any[]).find(
      (entry) => entry.entity === "Receipts",
    );
    expect(receiptUpdate.value.businessAddress).toBe(
      "Lekki\nhello@haircreed.com",
    );
  });
});
