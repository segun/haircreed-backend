/** @jest-environment node */
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
  ValidationPipe,
} from "@nestjs/common";
import { GUARDS_METADATA, PIPES_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { ReadAuthGuard } from "../database-reads/read-auth.guard";
import { GenerateInvoiceDto } from "./dto/generate-invoice.dto";
import { InvoiceCalculator } from "./invoice-calculator";
import { InvoiceRendererService } from "./invoice-renderer.service";
import { InvoicesController } from "./invoices.controller";

describe("Invoice generation", () => {
  const calculator = new InvoiceCalculator();
  const controller = new InvoicesController(
    calculator,
    new InvoiceRendererService(),
  );
  const pipe: ValidationPipe = Reflect.getMetadata(
    PIPES_METADATA,
    InvoicesController,
  )[0];
  const payload = {
    invoiceDate: "2026-12-02",
    businessName: "HairCreed",
    businessAddress: "Lekki, Lagos",
    currency: "₦",
    lineItems: [
      {
        description: "Custom wig",
        quantity: 2,
        unitPrice: 100.25,
        discountType: "percentage",
        discountValue: 10,
      },
    ],
  };
  const validate = (body: unknown) =>
    pipe.transform(body, { type: "body", metatype: GenerateInvoiceDto });
  const context = (user?: { role: string }) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
      getHandler: () => InvoicesController.prototype.generate,
      getClass: () => InvoicesController,
    } as unknown as ExecutionContext);
  const response = () => {
    const result = { set: jest.fn(), status: jest.fn(), end: jest.fn() };
    result.status.mockReturnValue(result);
    return result;
  };

  it("protects the endpoint and allows only admins and super admins", async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, InvoicesController)).toContain(
      ReadAuthGuard,
    );
    const guard = new ReadAuthGuard(new Reflector());
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      guard.canActivate(context({ role: "POS_OPERATOR" })),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(context({ role: "ADMIN" }))).resolves.toBe(
      true,
    );
    await expect(
      guard.canActivate(context({ role: "SUPER_ADMIN" })),
    ).resolves.toBe(true);
  });

  it("generates a downloadable PDF without customer details", async () => {
    const body = await validate(payload);
    const result = response();
    await controller.generate(body, result as any);
    expect(result.set).toHaveBeenCalledWith(
      expect.objectContaining({
        "Content-Type": "application/pdf",
        "Content-Disposition": expect.stringMatching(
          /attachment; filename="INV-20261202-[A-F0-9]{12}\.pdf"/,
        ),
        "Cache-Control": "no-store",
      }),
    );
    expect(result.status).toHaveBeenCalledWith(200);
    expect(result.end.mock.calls[0][0].subarray(0, 4).toString()).toBe("%PDF");
  });

  it("rejects client-supplied totals, invalid dates, and excessive discounts", async () => {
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
    const amount = await validate({
      ...payload,
      lineItems: [
        { ...payload.lineItems[0], discountType: "amount", discountValue: 201 },
      ],
    });
    expect(() => calculator.calculate(amount.lineItems)).toThrow(
      "discount cannot exceed the line amount",
    );
  });

  it("rounds each line before summing and calculates percentage discounts", () => {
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

  it("continues long invoices on subsequent pages", async () => {
    const lineItems = Array.from({ length: 35 }, (_, index) => ({
      ...payload.lineItems[0],
      description: `Custom wig ${index + 1} with a longer description`,
    }));
    const body = await validate({
      ...payload,
      customerDetails: "Ada\nLagos",
      lineItems,
    });
    const result = response();
    await controller.generate(body, result as any);
    const pdf: Buffer = result.end.mock.calls[0][0];
    expect(
      pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length,
    ).toBeGreaterThan(1);
  });
});
