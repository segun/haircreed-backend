import {
  Body,
  Controller,
  Post,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { randomBytes } from "crypto";
import { Response } from "express";
import { ReadAuthGuard, ReadRoles } from "../database-reads/read-auth.guard";
import { GenerateInvoiceDto } from "./dto/generate-invoice.dto";
import { InvoiceCalculator } from "./invoice-calculator";
import { InvoiceRendererService } from "./invoice-renderer.service";

@Controller("api/v1/invoices")
@UseGuards(ReadAuthGuard)
@ReadRoles("ADMIN", "SUPER_ADMIN")
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class InvoicesController {
  constructor(
    private readonly calculator: InvoiceCalculator,
    private readonly renderer: InvoiceRendererService,
  ) {}

  @Post("generate")
  async generate(
    @Body() body: GenerateInvoiceDto,
    @Res() response: Response,
  ): Promise<void> {
    const { lines, total } = this.calculator.calculate(body.lineItems);
    // A random reference needs no database sequence and is independent of receipts.
    const reference = `INV-${body.invoiceDate.replace(/-/g, "")}-${randomBytes(
      6,
    )
      .toString("hex")
      .toUpperCase()}`;
    const buffer = await this.renderer.render({
      ...body,
      lines,
      total,
      reference,
    });
    response.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${reference}.pdf"`,
      "Content-Length": buffer.length,
      "Cache-Control": "no-store",
    });
    response.status(200).end(buffer);
  }
}
