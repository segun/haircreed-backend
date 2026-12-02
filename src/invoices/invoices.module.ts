import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { InvoiceCalculator } from "./invoice-calculator";
import { InvoiceRendererService } from "./invoice-renderer.service";
import { InvoicesController } from "./invoices.controller";

@Module({
  imports: [AuthModule],
  controllers: [InvoicesController],
  providers: [InvoiceCalculator, InvoiceRendererService],
})
export class InvoicesModule {}
