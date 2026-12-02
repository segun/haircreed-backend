import { BadGatewayException, Injectable } from "@nestjs/common";
import Decimal from "decimal.js";
import { readFileSync } from "fs";
import PDFDocument = require("pdfkit");
import { GenerateInvoiceDto } from "./dto/generate-invoice.dto";
import { CalculatedInvoiceLine } from "./invoice-calculator";

const fonts = {
  regular: Uint8Array.from(
    readFileSync(
      require.resolve(
        "@fontsource/dejavu-sans/files/dejavu-sans-latin-400-normal.woff",
      ),
    ),
  ),
  bold: Uint8Array.from(
    readFileSync(
      require.resolve(
        "@fontsource/dejavu-sans/files/dejavu-sans-latin-700-normal.woff",
      ),
    ),
  ),
  italic: Uint8Array.from(
    readFileSync(
      require.resolve(
        "@fontsource/dejavu-sans/files/dejavu-sans-latin-400-italic.woff",
      ),
    ),
  ),
};

export interface RenderInvoicePayload extends GenerateInvoiceDto {
  reference: string;
  lines: CalculatedInvoiceLine[];
  total: Decimal;
}

@Injectable()
export class InvoiceRendererService {
  async render(invoice: RenderInvoicePayload): Promise<Buffer> {
    try {
      const doc = new PDFDocument({
        size: "LETTER",
        margin: 36,
        info: {
          Title: `Invoice ${invoice.reference}`,
          Author: invoice.businessName,
        },
      });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.registerFont("InvoiceRegular", fonts.regular);
      doc.registerFont("InvoiceBold", fonts.bold);
      doc.registerFont("InvoiceItalic", fonts.italic);

      const left = 36;
      const right = 576;
      const width = right - left;
      const bottom = 748;
      const ink = "#282828";
      const muted = "#747474";
      const rule = "#B8B8B8";
      const fill = "#F2F2F2";
      const columns = [left, 276, 315, 402, 487, right];
      const money = (value: Decimal | number) => {
        const [whole, fraction] = new Decimal(value).toFixed(2).split(".");
        return `${invoice.currency}${whole.replace(
          /\B(?=(\d{3})+(?!\d))/g,
          ",",
        )}.${fraction}`;
      };
      const addContinuationPage = () => {
        doc.addPage();
        doc
          .font("InvoiceRegular")
          .fontSize(12)
          .fillColor(muted)
          .text("INVOICE CONTINUED", left, 38, { width, align: "right" });
        doc
          .font("InvoiceRegular")
          .fontSize(8)
          .fillColor(ink)
          .text(invoice.reference, left, 42, { width: 260 });
        doc.y = 70;
      };
      const ensureSpace = (height: number) => {
        if (doc.y + height > bottom) addContinuationPage();
      };
      const drawMetadata = (label: string, value: string, y: number) => {
        doc
          .font("InvoiceBold")
          .fontSize(7)
          .fillColor(ink)
          .text(label, 390, y, { width: 68, align: "right" });
        doc.font("InvoiceRegular").fontSize(7).text(value, 464, y, {
          width: 112,
          align: "right",
          lineBreak: false,
        });
        doc
          .strokeColor(rule)
          .lineWidth(0.5)
          .moveTo(390, y + 13)
          .lineTo(right, y + 13)
          .stroke();
      };

      let businessHeadingSize = 25;
      doc.font("InvoiceBold");
      while (businessHeadingSize > 12) {
        doc.fontSize(businessHeadingSize);
        if (
          doc.heightOfString(invoice.businessName.toUpperCase(), {
            width: 250,
          }) <= 58
        )
          break;
        businessHeadingSize -= 1;
      }
      doc
        .fillColor("#000000")
        .text(invoice.businessName.toUpperCase(), left, 38, {
          width: 250,
          characterSpacing: 0.4,
        });
      const fromY = Math.max(98, doc.y + 14);
      doc
        .font("InvoiceRegular")
        .fontSize(18)
        .fillColor(muted)
        .text("INVOICE", 410, 42, { width: 166, align: "right" });
      drawMetadata(
        "DATE",
        new Date(`${invoice.invoiceDate}T00:00:00Z`).toLocaleDateString(
          "en-GB",
          {
            day: "2-digit",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          },
        ),
        98,
      );
      drawMetadata("INVOICE NO.", invoice.reference, 132);

      doc
        .font("InvoiceRegular")
        .fontSize(9)
        .fillColor(ink)
        .text(invoice.businessName, left, fromY, { width: 245 });
      doc.fillColor(muted).text(invoice.businessAddress, left, doc.y + 4, {
        width: 245,
        lineGap: 3,
      });

      doc.y = Math.max(204, doc.y + 30);
      if (invoice.customerDetails?.trim()) {
        ensureSpace(55);
        const sectionY = doc.y;
        doc
          .font("InvoiceBold")
          .fontSize(8)
          .fillColor(ink)
          .text("BILL TO", left, sectionY);
        doc
          .strokeColor(rule)
          .lineWidth(0.5)
          .moveTo(left, sectionY + 13)
          .lineTo(282, sectionY + 13)
          .stroke();
        // PDFKit flows long customer details onto subsequent pages without clipping them.
        doc
          .font("InvoiceRegular")
          .fontSize(9)
          .fillColor(muted)
          .text(invoice.customerDetails.trim(), left, sectionY + 25, {
            width: 246,
            lineGap: 3,
          });
        doc.y += 28;
      } else {
        doc.y += 15;
      }

      const drawTableHeader = () => {
        const y = doc.y;
        doc.rect(left, y, width, 22).fill(fill);
        const headers = [
          "DESCRIPTION",
          "QTY",
          "UNIT PRICE",
          "DISCOUNT",
          "TOTAL",
        ];
        headers.forEach((header, index) => {
          doc
            .font("InvoiceBold")
            .fontSize(7)
            .fillColor(ink)
            .text(header, columns[index] + 5, y + 8, {
              width: columns[index + 1] - columns[index] - 10,
              align: index === 0 ? "left" : index === 1 ? "center" : "right",
              lineBreak: false,
            });
        });
        doc.y = y + 22;
      };
      ensureSpace(70);
      drawTableHeader();
      for (const line of invoice.lines) {
        doc.font("InvoiceRegular").fontSize(8);
        const description = line.description.trim();
        const height = Math.max(
          28,
          doc.heightOfString(description, {
            width: columns[1] - columns[0] - 12,
            lineGap: 1,
          }) + 16,
        );
        if (doc.y + height > bottom) {
          addContinuationPage();
          drawTableHeader();
        }
        const y = doc.y;
        const values = [
          description,
          String(line.quantity),
          money(line.unitPrice),
          money(line.discountAmount),
          money(line.lineTotal),
        ];
        values.forEach((value, index) => {
          const cellWidth = columns[index + 1] - columns[index] - 12;
          let size = 8;
          doc.font("InvoiceRegular").fontSize(size);
          if (index > 0) {
            while (size > 5 && doc.widthOfString(value) > cellWidth) {
              size -= 0.5;
              doc.fontSize(size);
            }
          }
          doc
            .fillColor(index === 0 ? ink : muted)
            .text(value, columns[index] + 6, y + 8, {
              width: cellWidth,
              align: index === 0 ? "left" : index === 1 ? "center" : "right",
              lineBreak: index === 0,
              lineGap: 1,
            });
        });
        doc
          .strokeColor(rule)
          .lineWidth(0.45)
          .moveTo(left, y)
          .lineTo(right, y)
          .stroke();
        columns.forEach((x) =>
          doc
            .moveTo(x, y)
            .lineTo(x, y + height)
            .stroke(),
        );
        doc
          .moveTo(left, y + height)
          .lineTo(right, y + height)
          .stroke();
        doc.y = y + height;
      }

      // Keep the amount, bank information and thank-you message together.
      doc.y += 20;
      ensureSpace(260);
      const totalY = doc.y;
      doc
        .font("InvoiceBold")
        .fontSize(8)
        .fillColor(ink)
        .text("TOTAL", 402, totalY + 8, { width: 75, align: "right" });
      doc.rect(487, totalY, 89, 25).fill(fill);
      const totalText = money(invoice.total);
      let totalSize = 9;
      doc.font("InvoiceBold").fontSize(totalSize);
      while (totalSize > 5 && doc.widthOfString(totalText) > 77) {
        totalSize -= 0.5;
        doc.fontSize(totalSize);
      }
      doc
        .fillColor(ink)
        .text(totalText, 493, totalY + 8, {
          width: 77,
          align: "right",
          lineBreak: false,
        });

      const paymentY = totalY + 48;
      doc
        .font("InvoiceBold")
        .fontSize(9)
        .fillColor(ink)
        .text("PAYMENT DETAILS", left, paymentY);
      doc
        .font("InvoiceRegular")
        .fontSize(9)
        .fillColor(ink)
        .text(
          "CREEDLANE\n5401535339\nProvidusbank\n\nCREEDLANE\n1496038142\nAccessbank",
          left,
          paymentY + 16,
          { lineGap: 1 },
        );
      doc.text(
        "Kindly send a screenshot and name of sender so we confirm payment.\nIf you will not be making payment now, confirm availability with us before payment is made",
        left,
        doc.y + 10,
        {
          width,
          lineGap: 2,
        },
      );
      const thankYouY = doc.y + 22;
      doc
        .font("InvoiceItalic")
        .fontSize(8)
        .fillColor(muted)
        .text(
          `Thank you for choosing ${invoice.businessName}.`,
          left,
          thankYouY,
          { width, align: "center" },
        );
      doc
        .font("InvoiceRegular")
        .fontSize(18)
        .fillColor(ink)
        .text("THANK YOU", left, doc.y + 10, {
          width,
          align: "center",
          characterSpacing: 0.6,
        });

      return await new Promise<Buffer>((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
        doc.end();
      });
    } catch {
      throw new BadGatewayException("Invoice PDF generation failed");
    }
  }
}
