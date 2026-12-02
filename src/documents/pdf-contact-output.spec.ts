/** @jest-environment node */
import Decimal from "decimal.js";
import PDFDocument = require("pdfkit");
import { InvoiceRendererService } from "../invoices/invoice-renderer.service";
import { INVOICE_PAYMENT_NOTE } from "../invoices/invoice-payment-details";
import { ReceiptRendererService } from "../receipts/receipt-renderer.service";

describe("Receipt and invoice PDF contacts", () => {
  afterEach(() => jest.restoreAllMocks());

  it("adds default contact details before the receipt thank-you, even after a full table", async () => {
    const text = jest.spyOn(PDFDocument.prototype, "text");
    const lineItems = Array.from({ length: 30 }, (_, index) => ({
      id: String(index),
      description: `Hair ${index + 1}`,
      quantity: 1,
      amount: 100,
      discount: 0,
    }));
    const pdf = await new ReceiptRendererService().render({
      receiptNumber: 12,
      receiptDate: 1796169600000,
      businessName: "HairCreed",
      businessAddress: "Lekki, Lagos",
      customerName: "Ada",
      customerEmail: "ada@example.com",
      customerPhone: "123",
      currency: "₦",
      lineItems,
      lineTotals: lineItems.map(() => 100),
      totalAmount: 3000,
      renderTimestamp: 1796169600000,
    });
    const values = text.mock.calls.map((call) => call[0]);
    expect(values).toContain("Lekki, Lagos\nsupport@haircreed.com");
    expect(values).toEqual(
      expect.arrayContaining([
        "You can reach us on",
        "+234 812 432 8001",
        "@haircreed",
        "support@haircreed.com",
      ]),
    );
    expect(values.indexOf("You can reach us on")).toBeLessThan(
      values.indexOf("Thank you for choosing HairCreed."),
    );
    expect(
      pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length,
    ).toBeGreaterThan(1);
    expect(values).not.toContain("THANK YOU");
    const contactY = text.mock.calls.find(
      (call) => call[0] === "You can reach us on",
    )?.[2];
    for (const value of [
      "+234 812 432 8001",
      "@haircreed",
      "support@haircreed.com",
    ]) {
      expect(text.mock.calls.find((call) => call[0] === value)?.[2]).toBe(
        contactY,
      );
    }
  });

  it("uses the saved email after the payment instructions on an invoice", async () => {
    const text = jest.spyOn(PDFDocument.prototype, "text");
    const item = {
      description: "Wig",
      quantity: 1,
      unitPrice: 100,
      discountType: "amount" as const,
      discountValue: 0,
    };
    await new InvoiceRendererService().render({
      invoiceDate: "2026-12-02",
      businessName: "HairCreed",
      businessAddress: "Lekki\nhello@haircreed.com",
      currency: "₦",
      lineItems: [item],
      lines: [
        {
          ...item,
          discountAmount: new Decimal(0),
          lineTotal: new Decimal(100),
        },
      ],
      total: new Decimal(100),
      reference: "INV-TEST",
    });
    const values = text.mock.calls.map((call) => call[0]);
    expect(values).toContain("Lekki\nhello@haircreed.com");
    expect(values).toContain("hello@haircreed.com");
    expect(values.indexOf(INVOICE_PAYMENT_NOTE)).toBeLessThan(
      values.indexOf("You can reach us on"),
    );
    expect(values.indexOf("You can reach us on")).toBeLessThan(
      values.indexOf("Thank you for choosing HairCreed."),
    );
    expect(
      text.mock.calls.some(
        (call) =>
          (call[3] as { link?: string })?.link === "mailto:hello@haircreed.com",
      ),
    ).toBe(true);
    expect(values).not.toContain("THANK YOU");
    const accounts = text.mock.calls.filter(
      (call) => typeof call[0] === "string" && call[0].includes("CREEDLANE"),
    );
    expect(accounts).toHaveLength(2);
    expect(accounts[0][2]).toBe(accounts[1][2]);
    expect(Number(accounts[0][1])).toBeLessThan(Number(accounts[1][1]));
    const contactY = text.mock.calls.find(
      (call) => call[0] === "You can reach us on",
    )?.[2];
    for (const value of [
      "+234 812 432 8001",
      "@haircreed",
      "hello@haircreed.com",
    ]) {
      expect(text.mock.calls.find((call) => call[0] === value)?.[2]).toBe(
        contactY,
      );
    }
  });
});
