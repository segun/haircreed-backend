import {
  DEFAULT_BUSINESS_EMAIL,
  INSTAGRAM_HANDLE,
  WHATSAPP_NUMBER,
} from "./business-contact";

type ContactOptions = {
  x: number;
  y: number;
  width: number;
  email?: string;
  font: string;
};

const rows = (email: string) =>
  [
    {
      kind: "whatsapp",
      text: WHATSAPP_NUMBER,
      link: "https://wa.me/2348124328001",
    },
    {
      kind: "instagram",
      text: INSTAGRAM_HANDLE,
      link: "https://instagram.com/haircreed",
    },
    { kind: "email", text: email, link: `mailto:${email}` },
  ] as const;

export function contactBlockHeight(
  doc: PDFKit.PDFDocument,
  width: number,
  email: string,
  font: string,
): number {
  contactLayout(doc, width, email, font);
  return 14;
}

function contactLayout(
  doc: PDFKit.PDFDocument,
  width: number,
  email: string,
  font: string,
) {
  const contacts = rows(email);
  let size = 9;
  let widths: number[] = [];
  let introWidth = 0;
  const measure = () => {
    doc.font(font).fontSize(size);
    introWidth = doc.widthOfString("You can reach us on");
    widths = contacts.map((row) => doc.widthOfString(row.text));
    return (
      introWidth +
      12 +
      widths.reduce((sum, itemWidth) => sum + 16 + itemWidth, 0) +
      20
    );
  };
  let needed = measure();
  while (needed > width && size > 7) {
    size -= 0.5;
    needed = measure();
  }
  const emailWidth = Math.min(
    widths[2],
    Math.max(1, width - (needed - widths[2])),
  );
  const emailScale = widths[2] > 0 ? (emailWidth / widths[2]) * 100 : 100;
  return { size, widths, introWidth, emailWidth, emailScale };
}

function drawIcon(
  doc: PDFKit.PDFDocument,
  kind: string,
  x: number,
  y: number,
): void {
  doc.save().strokeColor("#444444").fillColor("#444444").lineWidth(0.9);
  if (kind === "whatsapp") {
    // WhatsApp vector from Simple Icons (CC0), scaled from its 24-unit view box.
    doc
      .save()
      .translate(x, y)
      .scale(0.5)
      .path(
        "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1 -5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1 -1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0 -3.48-8.413Z",
      )
      .fill()
      .restore();
  } else if (kind === "instagram") {
    doc.roundedRect(x + 1, y + 0.5, 10, 10, 2.5).stroke();
    doc.circle(x + 6, y + 5.5, 2.3).stroke();
    doc.circle(x + 9, y + 2.5, 0.7).fill();
  } else {
    doc.roundedRect(x + 0.7, y + 1.8, 10.6, 7.8, 1).stroke();
    doc
      .moveTo(x + 1.2, y + 2.6)
      .lineTo(x + 6, y + 6)
      .lineTo(x + 10.8, y + 2.6)
      .stroke();
  }
  doc.restore();
}

export function drawContactBlock(
  doc: PDFKit.PDFDocument,
  options: ContactOptions,
): number {
  const { x, y, width, font } = options;
  const email = options.email || DEFAULT_BUSINESS_EMAIL;
  const layout = contactLayout(doc, width, email, font);
  doc.font(font).fontSize(layout.size).fillColor("#282828");
  doc.text("You can reach us on", x, y, { lineBreak: false });
  let cursor = x + layout.introWidth + 12;
  rows(email).forEach((row, index) => {
    drawIcon(doc, row.kind, cursor, y);
    const textOptions = {
      width: (index === 2 ? layout.emailWidth : layout.widths[index]) + 1,
      lineBreak: false,
      link: row.link,
      ...(index === 2 ? { horizontalScaling: layout.emailScale } : {}),
    };
    doc
      .font(font)
      .fontSize(layout.size)
      .fillColor("#282828")
      .text(row.text, cursor + 16, y, textOptions);
    cursor += 16 + layout.widths[index] + 10;
  });
  doc.y = y + 14;
  return doc.y;
}
