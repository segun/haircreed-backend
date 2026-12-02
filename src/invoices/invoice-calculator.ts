import { Injectable, UnprocessableEntityException } from "@nestjs/common";
import Decimal from "decimal.js";
import { InvoiceLineItemDto } from "./dto/generate-invoice.dto";

export interface CalculatedInvoiceLine extends InvoiceLineItemDto {
  discountAmount: Decimal;
  lineTotal: Decimal;
}

@Injectable()
export class InvoiceCalculator {
  calculate(lineItems: InvoiceLineItemDto[]): {
    lines: CalculatedInvoiceLine[];
    total: Decimal;
  } {
    let total = new Decimal(0);
    const lines = lineItems.map((item, index) => {
      // Round the gross and discount per line so displayed lines sum to the total.
      const gross = new Decimal(item.quantity)
        .times(item.unitPrice)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const value = new Decimal(item.discountValue);
      if (item.discountType === "percentage" && value.greaterThan(100)) {
        throw new UnprocessableEntityException(
          `Line ${index + 1}: discount percentage cannot exceed 100%.`,
        );
      }
      const discountAmount = (
        item.discountType === "percentage"
          ? gross.times(value).dividedBy(100)
          : value
      ).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      if (discountAmount.greaterThan(gross)) {
        throw new UnprocessableEntityException(
          `Line ${index + 1}: discount cannot exceed the line amount.`,
        );
      }
      const lineTotal = gross.minus(discountAmount);
      total = total.plus(lineTotal);
      return { ...item, discountAmount, lineTotal };
    });
    return { lines, total };
  }
}
