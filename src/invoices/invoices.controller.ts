import {
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query as QueryDecorator,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { Request, Response } from "express";
import { ReadAuthGuard, ReadRoles } from "../database-reads/read-auth.guard";
import { Query } from "../database-reads/read-query";
import { AuthenticatedPrincipal } from "../types";
import {
  GenerateInvoiceDto,
  UpdateInvoiceDto,
} from "./dto/generate-invoice.dto";
import { InvoicesService, StoredInvoice } from "./invoices.service";

type AuthenticatedRequest = Request & { user: AuthenticatedPrincipal };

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
  constructor(private readonly invoices: InvoicesService) {}

  private sendPdf(
    response: Response,
    invoice: StoredInvoice,
    buffer: Buffer,
  ): void {
    response.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoice.invoiceNumber}.pdf"`,
      "Content-Length": buffer.length,
      "Cache-Control": "no-store",
      "X-Invoice-Id": invoice.id,
    });
    response.status(200).end(buffer);
  }

  @Post("generate")
  async generate(
    @Body() body: GenerateInvoiceDto,
    @Headers("idempotency-key") key: string,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const { invoice, buffer } = await this.invoices.create(
      body,
      request.user.id,
      key,
    );
    this.sendPdf(response, invoice, buffer);
  }

  @Get()
  list(@QueryDecorator() query: Query) {
    return this.invoices.list(query);
  }

  @Get(":id/pdf")
  async download(
    @Param("id") id: string,
    @QueryDecorator("version") version: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const invoice = await this.invoices.findOne(id);
    if (
      version !== undefined &&
      (!/^\d+$/.test(version) || Number(version) !== invoice.version)
    ) {
      throw new ConflictException(
        "This invoice was changed by another user. Reload it before downloading.",
      );
    }
    this.sendPdf(response, invoice, await this.invoices.render(invoice));
  }

  @Get(":id")
  async findOne(@Param("id") id: string) {
    return { data: await this.invoices.findOne(id) };
  }

  @Put(":id")
  @ReadRoles("SUPER_ADMIN")
  async update(
    @Param("id") id: string,
    @Body() body: UpdateInvoiceDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return { data: await this.invoices.update(id, body, request.user.id) };
  }
}
