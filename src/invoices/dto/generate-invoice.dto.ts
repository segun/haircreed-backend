import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";

export class InvoiceLineItemDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/)
  @MaxLength(500)
  @Matches(/^(?:[^\n]*\n){0,20}[^\n]*$/, {
    message: "Description cannot contain more than 20 line breaks",
  })
  description: string;

  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(100000)
  quantity: number;

  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000000)
  unitPrice: number;

  @IsIn(["amount", "percentage"])
  discountType: "amount" | "percentage";

  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10000000000000)
  discountValue: number;
}

export class GenerateInvoiceDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  invoiceDate: string;

  @IsString()
  @Matches(/\S/)
  @Matches(/^[^\r\n]+$/)
  @MaxLength(120)
  businessName: string;

  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  businessAddress: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  customerDetails?: string;

  @IsString()
  @Matches(/\S/)
  @Matches(/^[^\r\n]+$/)
  @MaxLength(8)
  currency: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineItemDto)
  lineItems: InvoiceLineItemDto[];
}

export class UpdateInvoiceDto extends GenerateInvoiceDto {
  @IsInt()
  @Min(1)
  version: number;
}
