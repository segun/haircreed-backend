/** @jest-environment node */
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
  ValidationPipe,
} from "@nestjs/common";
import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { createHash } from "crypto";
import { ReadAuthGuard } from "../database-reads/read-auth.guard";
import { GenerateInvoiceDto } from "./dto/generate-invoice.dto";
import { InvoiceCalculator } from "./invoice-calculator";
import { InvoiceRendererService } from "./invoice-renderer.service";
import { InvoicesController } from "./invoices.controller";
import { InvoicesService, invoiceSearchSuffixes } from "./invoices.service";

describe("Saved invoices", () => {
  const calculator = new InvoiceCalculator();
  const pipe: ValidationPipe = Reflect.getMetadata(
    PIPES_METADATA,
    InvoicesController,
  )[0];
  const payload = {
    invoiceDate: "2026-12-02",
    businessName: "HairCreed",
    businessAddress: "Lekki, Lagos",
    customerDetails: "Olusegun\nLagos",
    currency: "₦",
    lineItems: [
      {
        description: "Premium human hair wig",
        quantity: 2,
        unitPrice: 100.25,
        discountType: "percentage",
        discountValue: 10,
      },
    ],
  };
  const validate = (body: unknown) =>
    pipe.transform(body, { type: "body", metatype: GenerateInvoiceDto });
  const context = (
    role?: string,
    handler = InvoicesController.prototype.generate,
  ) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user: role ? { role } : undefined }),
      }),
      getHandler: () => handler,
      getClass: () => InvoicesController,
    } as unknown as ExecutionContext);
  const makeService = () => {
    const connection = {
      query: jest.fn().mockResolvedValue([[]]),
      beginTransaction: jest.fn(),
      commit: jest.fn(),
      rollback: jest.fn(),
      release: jest.fn(),
    };
    const pool = {
      query: jest.fn().mockResolvedValue([[]]),
      getConnection: jest.fn().mockResolvedValue(connection),
    };
    const renderer = new InvoiceRendererService();
    return {
      service: new InvoicesService(pool as any, calculator, renderer),
      connection,
      pool,
      renderer,
    };
  };

  it("allows admins to view and regenerate but restricts editing to super admins", async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, InvoicesController)).toContain(
      ReadAuthGuard,
    );
    const guard = new ReadAuthGuard(new Reflector());
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      guard.canActivate(context("POS_OPERATOR")),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(context("ADMIN"))).resolves.toBe(true);
    await expect(
      guard.canActivate(
        context("ADMIN", InvoicesController.prototype.download as any),
      ),
    ).resolves.toBe(true);
    await expect(
      guard.canActivate(
        context("ADMIN", InvoicesController.prototype.update as any),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      guard.canActivate(
        context("SUPER_ADMIN", InvoicesController.prototype.update as any),
      ),
    ).resolves.toBe(true);
  });

  it("saves invoice details and searchable terms atomically, without saving the PDF", async () => {
    const { service, connection } = makeService();
    const body = await validate(payload);
    const result = await service.create(body, "admin-1", "request-1");
    expect(result.buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(result.invoice.invoiceNumber).toMatch(/^INV-20261202-[A-F0-9]{12}$/);
    expect(result.invoice.totalAmount).toBe("180.45");
    expect(result.invoice.businessAddress).toBe(
      "Lekki, Lagos\nsupport@haircreed.com",
    );
    expect(result.invoice.lineAmounts).toEqual([
      { discountAmount: "20.05", lineTotal: "180.45" },
    ]);
    expect(connection.beginTransaction).toHaveBeenCalled();
    const insert = connection.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO `Invoices`"),
    );
    expect(insert).toBeDefined();
    expect(insert![1]).toContain("180.45");
    expect(insert![1]).toContain(JSON.stringify(body.lineItems));
    expect(insert![1]).toContain(JSON.stringify(result.invoice.lineAmounts));
    expect(insert![1]).not.toContain(result.buffer);
    const index = connection.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO `InvoiceSearchWords`"),
    );
    expect(index![1][0]).toEqual(
      expect.arrayContaining([
        ["C", "segun", result.invoice.id],
        ["I", "wig", result.invoice.id],
        [
          "N",
          result.invoice.invoiceNumber.toLowerCase().slice(-6),
          result.invoice.id,
        ],
      ]),
    );
    expect(connection.commit).toHaveBeenCalled();
    expect(connection.rollback).not.toHaveBeenCalled();
  });

  it("rolls back invoice creation when search indexing fails", async () => {
    const { service, connection } = makeService();
    connection.query
      .mockResolvedValueOnce([[]])
      .mockRejectedValueOnce(new Error("index write failed"));
    await expect(
      service.create(await validate(payload), "admin-1", "request-2"),
    ).rejects.toThrow("index write failed");
    expect(connection.rollback).toHaveBeenCalled();
    expect(connection.commit).not.toHaveBeenCalled();
  });

  it("allows an invoice without customer details", async () => {
    const { service, connection } = makeService();
    const { customerDetails: _customerDetails, ...anonymous } = payload;
    const result = await service.create(
      await validate(anonymous),
      "admin-1",
      "anonymous-key",
    );
    expect(result.invoice.customerDetails).toBe("");
    const index = connection.query.mock.calls.find(([sql]) =>
      sql.includes("INSERT INTO `InvoiceSearchWords`"),
    );
    expect(index![1][0].some(([kind]: string[]) => kind === "C")).toBe(false);
  });

  it("snapshots the configured email when a new address has none", async () => {
    const { service, pool } = makeService();
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([
        [
          {
            settings: JSON.stringify({ businessEmail: "hello@haircreed.com" }),
          },
        ],
      ]);
    const { invoice } = await service.create(
      await validate(payload),
      "admin-1",
      "configured-email",
    );
    expect(invoice.businessAddress).toBe("Lekki, Lagos\nhello@haircreed.com");
  });

  it("regenerates using saved amounts and payment details", async () => {
    const { service, renderer } = makeService();
    const { invoice } = await service.create(
      await validate(payload),
      "admin-1",
      "render-key",
    );
    const render = jest
      .spyOn(renderer, "render")
      .mockResolvedValue(Buffer.from("%PDF"));
    const calculate = jest.spyOn(calculator, "calculate");
    await service.render(invoice);
    expect(calculate).not.toHaveBeenCalled();
    const rendered = render.mock.calls[0][0];
    expect(rendered.reference).toBe(invoice.invoiceNumber);
    expect(rendered.total.toFixed(2)).toBe("180.45");
    expect(rendered.lines[0].discountAmount.toFixed(2)).toBe("20.05");
    expect(rendered.paymentDetails).toBe(invoice.paymentDetails);
    calculate.mockRestore();
    render.mockRestore();
  });

  it("reuses a saved invoice on a retry with the same request key", async () => {
    const { service, pool } = makeService();
    const body = await validate(payload);
    const first = await service.create(body, "admin-1", "retry-key");
    const snapshot = {
      invoiceDate: payload.invoiceDate,
      businessName: payload.businessName,
      businessAddress: payload.businessAddress,
      customerDetails: payload.customerDetails,
      currency: payload.currency,
      lineItems: payload.lineItems,
    };
    const creationHash = createHash("sha256")
      .update(JSON.stringify(snapshot))
      .digest("hex");
    pool.query.mockResolvedValueOnce([[{ ...first.invoice, creationHash }]]);
    const retry = await service.create(body, "admin-1", "retry-key");
    expect(retry.invoice.id).toBe(first.invoice.id);
    expect(retry.invoice.invoiceNumber).toBe(first.invoice.invoiceNumber);
    expect(pool.getConnection).toHaveBeenCalledTimes(1);
    pool.query.mockResolvedValueOnce([[{ ...first.invoice, creationHash }]]);
    await expect(
      service.create(
        { ...body, customerDetails: "Different" },
        "admin-1",
        "retry-key",
      ),
    ).rejects.toThrow("already used for a different invoice");
    expect(pool.getConnection).toHaveBeenCalledTimes(1);
  });

  it("keeps the same invoice number and rejects stale edits", async () => {
    const { service, connection, pool } = makeService();
    connection.query
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValue([[]]);
    pool.query.mockResolvedValueOnce([[]]).mockResolvedValueOnce([
      [
        {
          ...payload,
          id: "invoice-1",
          invoiceNumber: "INV-ORIGINAL",
          totalAmount: "180.45",
          lineAmounts: [{ discountAmount: "20.05", lineTotal: "180.45" }],
          paymentDetails: "bank",
          paymentNote: "note",
          version: 2,
          createdAt: 1,
          updatedAt: 2,
          createdByUserId: "a",
          updatedByUserId: "s",
        },
      ],
    ]);
    const updated = await service.update(
      "invoice-1",
      { ...(await validate(payload)), version: 1 },
      "super-1",
    );
    expect(updated.invoiceNumber).toBe("INV-ORIGINAL");
    expect(updated.version).toBe(2);
    expect(connection.query.mock.calls[0][0]).toContain(
      "WHERE id = ? AND `version` = ?",
    );
    expect(connection.query.mock.calls[1][0]).toContain("kind IN ('C', 'I')");
    expect(connection.commit).toHaveBeenCalled();

    const stale = makeService();
    stale.connection.query
      .mockResolvedValueOnce([{ affectedRows: 0 }])
      .mockResolvedValueOnce([[{ id: "invoice-1" }]]);
    await expect(
      stale.service.update(
        "invoice-1",
        { ...(await validate(payload)), version: 1 },
        "super-1",
      ),
    ).rejects.toThrow("changed by another user");
    expect(stale.connection.rollback).toHaveBeenCalled();
    expect(stale.connection.commit).not.toHaveBeenCalled();
  });

  it("uses indexed searches for customer, item, date, number and exact total", async () => {
    const { service, pool } = makeService();
    pool.query
      .mockResolvedValueOnce([[{ totalItems: 0 }]])
      .mockResolvedValueOnce([[]]);
    const result = await service.list({
      customer: "Segun",
      item: "wig",
      invoiceNumber: "a12%",
      invoiceDate: "2026-12-02",
      totalAmount: "180.45",
      page: "1",
    });
    expect(result.pagination.totalItems).toBe(0);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain("InvoiceSearchWords");
    expect(sql).toContain("i.invoiceDate = ?");
    expect(sql).toContain("i.totalAmount = ?");
    expect(params).toEqual([
      "C",
      "segun%",
      "I",
      "wig%",
      "2026-12-02",
      "a12!%%",
      "180.45",
    ]);
    expect(invoiceSearchSuffixes("Olusegun")).toContain("segun");
    expect(pool.query.mock.calls[1][0]).not.toContain("lineItems");
  });

  it("validates invoice input and rounds each line before summing", async () => {
    await expect(validate({ ...payload, total: 1 })).rejects.toThrow();
    await expect(
      validate({ ...payload, invoiceDate: "2026-02-30" }),
    ).rejects.toThrow();
    const percentage = await validate({
      ...payload,
      lineItems: [{ ...payload.lineItems[0], discountValue: 101 }],
    });
    expect(() => calculator.calculate(percentage.lineItems)).toThrow(
      "discount percentage cannot exceed 100%",
    );
    const result = calculator.calculate([
      {
        description: "First",
        quantity: 0.15,
        unitPrice: 0.1,
        discountType: "percentage",
        discountValue: 50,
      },
      {
        description: "Second",
        quantity: 1,
        unitPrice: 0.1,
        discountType: "amount",
        discountValue: 0.01,
      },
    ]);
    expect(result.lines.map((line) => line.lineTotal.toFixed(2))).toEqual([
      "0.01",
      "0.09",
    ]);
    expect(result.total.toFixed(2)).toBe("0.10");
  });
});
