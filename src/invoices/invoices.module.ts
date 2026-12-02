import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { InvoiceCalculator } from "./invoice-calculator";
import { InvoiceRendererService } from "./invoice-renderer.service";
import { InvoicesController } from "./invoices.controller";
import { InvoicesService } from "./invoices.service";

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [InvoicesController],
  providers: [InvoiceCalculator, InvoiceRendererService, InvoicesService],
})
export class InvoicesModule {}
