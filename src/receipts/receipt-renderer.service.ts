import { BadGatewayException, Injectable } from "@nestjs/common";
import { readFileSync } from "fs";
import PDFDocument = require("pdfkit");
import { ReceiptLineItem } from "../types";
import {
  addressWithBusinessEmail,
  businessEmailFromAddress,
  DEFAULT_BUSINESS_EMAIL,
} from "../documents/business-contact";
import {
  contactBlockHeight,
  drawContactBlock,
} from "../documents/pdf-contact-block";

const receiptFonts = {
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

export interface RenderReceiptPayload {
  receiptNumber: number;
  receiptDate: number;
  businessName: string;
  businessAddress: string;
  businessLogo?: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  currency: string;
  lineItems: ReceiptLineItem[];
  lineTotals: number[];
  totalAmount: number;
  renderTimestamp: number;
}

@Injectable()
export class ReceiptRendererService {
  async render(receipt: RenderReceiptPayload): Promise<Buffer> {
    try {
      const timestamp = new Date(receipt.renderTimestamp);
      const doc = new PDFDocument({
        size: "LETTER",
        margin: 36,
        info: {
          Title: `Receipt ${receipt.receiptNumber}`,
          Author: receipt.businessName,
          CreationDate: timestamp,
          ModDate: timestamp,
        },
      });
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.registerFont("ReceiptRegular", receiptFonts.regular);
      doc.registerFont("ReceiptBold", receiptFonts.bold);
      doc.registerFont("ReceiptItalic", receiptFonts.italic);

      const pageLeft = 36;
      const pageRight = 576;
      const pageWidth = pageRight - pageLeft;
      const ink = "#282828";
      const muted = "#747474";
      const rule = "#B8B8B8";
      const fill = "#F2F2F2";
      const pageBottom = 748;
      const businessAddress = addressWithBusinessEmail(receipt.businessAddress);
      const contactEmail =
        businessEmailFromAddress(businessAddress) || DEFAULT_BUSINESS_EMAIL;
      const money = (value: number) =>
        `${receipt.currency}${value.toFixed(2)}`;
      const addContinuationPage = () => {
        doc.addPage();
        doc.font("ReceiptRegular").fontSize(14).fillColor(muted).text(
          "RECEIPT CONTINUED", pageLeft, 38, { width: pageWidth, align: "right" },
        );
        doc.font("ReceiptRegular").fontSize(8).fillColor(ink)
          .text(`#${receipt.receiptNumber}`, pageLeft, 42);
      };

      doc.fillColor(ink);


      doc
        .font("ReceiptBold")
        .fontSize(25)
        .fillColor("#000000")
        .text(receipt.businessName.toUpperCase(), pageLeft, 38, {
          width: 250,
          characterSpacing: 0.4,
        });
      const fromY = Math.max(76, doc.y + 8);


      doc
        .font("ReceiptRegular")
        .fontSize(18)
        .fillColor(muted)
        .text("RECEIPT", 410, 42, { width: 166, align: "right" });

      const metadataX = 410;
      const metadataWidth = 166;
      const metadataLabelWidth = 70;
      const metadataValueWidth = metadataWidth - metadataLabelWidth;
      const drawMetadata = (label: string, value: string, y: number) => {
        doc
          .font("ReceiptBold")
          .fontSize(7)
          .fillColor(ink)
          .text(label, metadataX, y, {
            width: metadataLabelWidth,
            align: "right",
          });
        doc
          .font("ReceiptRegular")
          .fontSize(8)
          .text(value, metadataX + metadataLabelWidth + 8, y - 1, {
            width: metadataValueWidth - 8,
            align: "right",
          });
        doc
          .strokeColor(rule)
          .lineWidth(0.5)
          .moveTo(metadataX, y + 12)
          .lineTo(pageRight, y + 12)
          .stroke();
      };

      drawMetadata(
        "DATE",
        new Date(receipt.receiptDate).toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }),
        80,
      );
      drawMetadata("RECEIPT NO.", String(receipt.receiptNumber), 108);

      doc.font("ReceiptRegular").fontSize(9).fillColor(ink)
        .text(receipt.businessName, pageLeft, fromY, { width: 245 });
      doc.fillColor(muted).text(businessAddress, pageLeft, doc.y + 2, {
        width: 245,
        lineGap: 2,
      });

      let sectionY = Math.max(139, doc.y + 12);
      if (sectionY + 70 + 22 + 28 > pageBottom) {
        addContinuationPage();
        sectionY = 82;
      }
      const sectionPage = doc.page;
      doc
        .font("ReceiptBold")
        .fontSize(8)
        .fillColor(ink)
        .text("BILL TO", pageLeft, sectionY);
      doc
        .strokeColor(rule)
        .lineWidth(0.5)
        .moveTo(pageLeft, sectionY + 11)
        .lineTo(282, sectionY + 11)
        .stroke();
      doc
        .font("ReceiptBold")
        .fontSize(8)
        .fillColor(ink)
        .text("PAYMENT", 330, sectionY);
      doc
        .strokeColor(rule)
        .moveTo(330, sectionY + 11)
        .lineTo(pageRight, sectionY + 11)
        .stroke();
      doc
        .font("ReceiptRegular")
        .fontSize(9)
        .fillColor(muted)
        .text("Payment received in full.", 330, sectionY + 20, {
          width: 246,
          align: "right",
        });

      doc.font("ReceiptBold").fontSize(10).fillColor(ink)
        .text(receipt.customerName, pageLeft, sectionY + 20, { width: 246 });
      doc.font("ReceiptRegular").fontSize(9).fillColor(muted)
        .text(receipt.customerEmail, pageLeft, doc.y + 2, { width: 246 });
      doc.text(receipt.customerPhone, pageLeft, doc.y + 2, { width: 246 });

      let tableTop = doc.page === sectionPage
        ? Math.max(sectionY + 70, doc.y + 10)
        : doc.y + 10;
      if (tableTop + 22 + 28 > pageBottom) {
        addContinuationPage();
        tableTop = 72;
      }
      const rowHeight = 28;
      const firstPageCapacity = Math.max(
        1,
        Math.floor((pageBottom - tableTop - 22) / rowHeight),
      );
      const continuationPageCapacity = Math.floor((pageBottom - 72 - 22) / rowHeight);
      const hasDiscount = receipt.lineItems.some((item) => item.discount > 0);
      const columns = hasDiscount
        ? [pageLeft, 300, 344, 426, 496, pageRight]
        : [pageLeft, 306, 350, 464, pageRight];
      const headers = hasDiscount
        ? ["DESCRIPTION", "QTY", "UNIT PRICE", "DISCOUNT", "TOTAL"]
        : ["DESCRIPTION", "QTY", "UNIT PRICE", "TOTAL"];
      const alignments: Array<"left" | "center" | "right"> = headers.map(
        (_, index) => (index === 0 ? "left" : index === 1 ? "center" : "right"),
      );

      const drawTable = (
        y: number,
        startIndex: number,
        itemCount: number,
      ) => {
        doc.rect(pageLeft, y, pageWidth, 22).fill(fill);
        headers.forEach((header, index) => {
          doc
            .font("ReceiptBold")
            .fontSize(7)
            .fillColor(ink)
            .text(header, columns[index] + 6, y + 8, {
              width: columns[index + 1] - columns[index] - 12,
              align: alignments[index],
            });
        });

        for (let row = 0; row <= itemCount; row += 1) {
          const rowY = y + 22 + row * rowHeight;
          doc
            .strokeColor(rule)
            .lineWidth(0.45)
            .moveTo(pageLeft, rowY)
            .lineTo(pageRight, rowY)
            .stroke();
        }
        columns.forEach((x) => {
          doc
            .strokeColor(rule)
            .lineWidth(0.45)
            .moveTo(x, y)
            .lineTo(x, y + 22 + itemCount * rowHeight)
            .stroke();
        });

        receipt.lineItems
          .slice(startIndex, startIndex + itemCount)
          .forEach((lineItem, pageIndex) => {
            const itemIndex = startIndex + pageIndex;
            const textY = y + 31 + pageIndex * rowHeight;
            const values = [
              lineItem.description,
              String(lineItem.quantity),
              money(lineItem.amount),
              ...(hasDiscount ? [money(lineItem.discount)] : []),
              money(receipt.lineTotals[itemIndex]),
            ];
            values.forEach((value, columnIndex) => {
              doc
                .font("ReceiptRegular")
                .fontSize(8)
                .fillColor(columnIndex === 0 ? ink : muted)
                .text(value, columns[columnIndex] + 6, textY, {
                  width: columns[columnIndex + 1] - columns[columnIndex] - 12,
                  align: alignments[columnIndex],
                  ellipsis: true,
                  lineBreak: false,
                });
            });
          });

        return y + 22 + itemCount * rowHeight;
      };

      let itemOffset = 0;
      let currentTableTop = tableTop;
      let capacity = firstPageCapacity;
      let tableBottom = tableTop;
      const contactsHeight = contactBlockHeight(
        doc, pageWidth, contactEmail, "ReceiptRegular",
      );
      const thankYouText = `Thank you for choosing ${receipt.businessName}.`;
      doc.font("ReceiptItalic").fontSize(8);
      const thankYouHeight = doc.heightOfString(thankYouText, { width: pageWidth });
      const footerHeight = 34 + contactsHeight + 8 + thankYouHeight + 4;
      while (itemOffset < receipt.lineItems.length) {
        const remainingItems = receipt.lineItems.length - itemOffset;
        const rowsWithFooter = Math.max(
          0,
          Math.floor((pageBottom - currentTableTop - 22 - 10 - footerHeight) / rowHeight),
        );
        let itemCount = Math.min(capacity, remainingItems);
        if (remainingItems <= capacity && remainingItems > rowsWithFooter) {
          if (itemCount === 1 && currentTableTop !== 72) {
            addContinuationPage();
            currentTableTop = 72;
            capacity = continuationPageCapacity;
            continue;
          }
          if (itemCount > 1) itemCount -= 1;
        }
        tableBottom = drawTable(currentTableTop, itemOffset, itemCount);
        itemOffset += itemCount;

        if (itemOffset < receipt.lineItems.length) {
          addContinuationPage();
          currentTableTop = 72;
          capacity = continuationPageCapacity;
        }
      }

      let totalY = tableBottom + 10;
      if (totalY + footerHeight > pageBottom) {
        addContinuationPage();
        totalY = 72;
      }
      const totalColumnLeft = columns[columns.length - 2];
      const totalColumnWidth = pageRight - totalColumnLeft;
      doc
        .font("ReceiptBold")
        .fontSize(8)
        .fillColor(ink)
        .text("TOTAL", totalColumnLeft - 76, totalY + 8, {
          width: 70,
          align: "right",
        });
      doc.rect(totalColumnLeft, totalY, totalColumnWidth, 25).fill(fill);
      doc
        .font("ReceiptBold")
        .fontSize(9)
        .fillColor(ink)
        .text(money(receipt.totalAmount), totalColumnLeft + 6, totalY + 8, {
          width: totalColumnWidth - 12,
          align: "right",
        });

      const contactEnd = drawContactBlock(doc, {
        x: pageLeft,
        y: totalY + 34,
        width: pageWidth,
        email: contactEmail,
        font: "ReceiptRegular",
      });
      const footerY = contactEnd + 8;
      doc
        .font("ReceiptItalic")
        .fontSize(8)
        .fillColor(muted)
        .text(thankYouText, pageLeft, footerY, {
          width: pageWidth,
          align: "center",
        });

      return await new Promise<Buffer>((resolve, reject) => {
        doc.on("end", () => resolve(Buffer.concat(chunks)));
        doc.on("error", reject);
        doc.end();
      });
    } catch (error) {
      throw new BadGatewayException({
        message: "Receipt PDF generation failed",
        code: "PDF_RENDER_FAILED",
        fieldErrors: {},
      });
    }
  }
}
