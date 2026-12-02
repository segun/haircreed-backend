import { BadGatewayException } from "@nestjs/common";
import PDFDocument = require("pdfkit");
import {
  ReceiptRendererService,
  RenderReceiptPayload,
} from "./receipt-renderer.service";

describe("ReceiptRendererService", () => {
  const renderer = new ReceiptRendererService();
  const payload: RenderReceiptPayload = {
    receiptNumber: 23,
    receiptDate: 1789430400000,
    businessName: "HairCreed",
    businessAddress: "1 Example Street\nAccra",
    customerName: "Ada Lovelace",
    customerEmail: "ada@example.com",
    customerPhone: "+233000000000",
    currency: "₦",
    lineItems: [
      {
        id: "line-1",
        description: "Custom wig fitting",
        quantity: 1,
        amount: 500,
        discount: 25,
      },
    ],
    lineTotals: [475],
    totalAmount: 475,
    renderTimestamp: 1789430400000,
  };

  it("renders a deterministic PDF for the same delivery attempt", async () => {
    const first = await renderer.render(payload);
    const second = await renderer.render(payload);

    expect(first.subarray(0, 4).toString()).toBe("%PDF");
    expect(second.equals(first)).toBe(true);
  });

  it("renders only the item rows and omits the unused discount column", async () => {
    const lines = jest.spyOn(PDFDocument.prototype, "lineTo");
    const rectangles = jest.spyOn(PDFDocument.prototype, "rect");
    const text = jest.spyOn(PDFDocument.prototype, "text");
    try {
      await renderer.render({
        ...payload,
        lineItems: [{ ...payload.lineItems[0], discount: 0 }],
        lineTotals: [500],
        totalAmount: 500,
      });

      // The left edge ends immediately after the single item row.
      const header = rectangles.mock.calls.find(
        ([x, , width, height]) => x === 36 && width === 540 && height === 22,
      );
      expect(header).toBeDefined();
      expect(lines.mock.calls.filter(([x]) => x === 36)).toEqual([
        [36, Number(header![1]) + 22 + 28],
      ]);
      expect(text.mock.calls.map(([value]) => value)).not.toContain("DISCOUNT");
      expect(text.mock.calls.map(([value]) => value)).toContain("₦500.00");
    } finally {
      lines.mockRestore();
      rectangles.mockRestore();
      text.mockRestore();
    }
  });

  it("keeps the discount column when any item has a discount", async () => {
    const text = jest.spyOn(PDFDocument.prototype, "text");
    try {
      await renderer.render({
        ...payload,
        lineItems: [
          { ...payload.lineItems[0], discount: 0 },
          { ...payload.lineItems[0], id: "line-2" },
        ],
        lineTotals: [500, 475],
        totalAmount: 975,
      });

      const printed = text.mock.calls.map(([value]) => value);
      expect(printed).toContain("DISCOUNT");
      expect(printed).toContain("₦25.00");
      expect(printed).toContain("₦475.00");
      expect(printed).toContain("₦975.00");
    } finally {
      text.mockRestore();
    }
  });

  it("keeps continuation pages compact and preserves discounts on every page", async () => {
    const lines = jest.spyOn(PDFDocument.prototype, "lineTo");
    const rectangles = jest.spyOn(PDFDocument.prototype, "rect");
    const text = jest.spyOn(PDFDocument.prototype, "text");
    try {
      const lineItems = Array.from({ length: 30 }, (_, index) => ({
        ...payload.lineItems[0],
        id: `line-${index + 1}`,
        discount: index === 29 ? 25 : 0,
      }));
      const pdf = await renderer.render({
        ...payload,
        lineItems,
        lineTotals: lineItems.map((item) => 500 - item.discount),
        totalAmount: 14975,
      });

      expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBe(2);
      const headers = rectangles.mock.calls.filter(
        ([x, , width, height]) => x === 36 && width === 540 && height === 22,
      );
      const edges = lines.mock.calls.filter(([x]) => x === 36);
      expect(headers).toHaveLength(2);
      expect(edges).toHaveLength(2);
      const rows = edges.map(
        ([, bottom], index) => (Number(bottom) - Number(headers[index][1]) - 22) / 28,
      );
      expect(rows.every((count) => Number.isInteger(count) && count > 0)).toBe(true);
      expect(rows[0] + rows[1]).toBe(30);
      expect(text.mock.calls.filter(([value]) => value === "DISCOUNT")).toHaveLength(2);
      expect(text.mock.calls.map(([value]) => value)).toContain("₦14975.00");
    } finally {
      lines.mockRestore();
      rectangles.mockRestore();
      text.mockRestore();
    }
  });

  it("rejects a logo that is not a supported data URL", async () => {
    await expect(
      renderer.render({
        ...payload,
        businessLogo: "https://example.com/logo.png",
      }),
    ).rejects.toThrow(BadGatewayException);
  });

  it("continues long item tables on additional pages", async () => {
    const lineItems = Array.from({ length: 31 }, (_, index) => ({
      ...payload.lineItems[0],
      id: `line-${index + 1}`,
      description: `Custom wig fitting ${index + 1}`,
    }));
    const pdf = await renderer.render({
      ...payload,
      lineItems,
      lineTotals: lineItems.map(() => 475),
      totalAmount: 14725,
    });

    const pageCount = pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length;
    expect(pageCount).toBeGreaterThan(1);
  });

  it("fits a typical 12-item receipt on one page", async () => {
    const lineItems = Array.from({ length: 12 }, (_, index) => ({
      ...payload.lineItems[0],
      id: `line-${index + 1}`,
    }));
    const pdf = await renderer.render({
      ...payload,
      lineItems,
      lineTotals: lineItems.map(() => 475),
      totalAmount: 5700,
    });
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBe(1);
  });
});
