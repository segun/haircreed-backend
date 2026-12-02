import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "crypto";
import Decimal from "decimal.js";
import {
  Pool,
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";
import {
  pagination,
  Query,
  text,
  validateKeys,
} from "../database-reads/read-query";
import {
  GenerateInvoiceDto,
  UpdateInvoiceDto,
} from "./dto/generate-invoice.dto";
import { InvoiceCalculator } from "./invoice-calculator";
import {
  addressWithBusinessEmail,
  businessEmailFromAddress,
  configuredBusinessEmail,
} from "../documents/business-contact";
import {
  INVOICE_PAYMENT_DETAILS,
  INVOICE_PAYMENT_NOTE,
} from "./invoice-payment-details";
import { InvoiceRendererService } from "./invoice-renderer.service";

export type StoredInvoice = GenerateInvoiceDto & {
  id: string;
  invoiceNumber: string;
  totalAmount: string;
  lineAmounts: Array<{ discountAmount: string; lineTotal: string }>;
  paymentDetails: string;
  paymentNote: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  createdByUserId: string;
  updatedByUserId: string;
};

const selection = `id, invoiceNumber, DATE_FORMAT(invoiceDate, '%Y-%m-%d') AS invoiceDate,
  businessName, businessAddress, customerDetails, currency, lineItems, lineAmounts,
  CAST(totalAmount AS CHAR) AS totalAmount, paymentDetails, paymentNote, \`version\`,
  createdAt, updatedAt, createdByUserId, updatedByUserId`;

// Indexed suffixes support substring searches using prefix index lookups.
export function invoiceSearchWords(value: string): string[] {
  const words =
    value
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  return [
    ...new Set(words.map((word) => Array.from(word).slice(0, 191).join(""))),
  ];
}

export function invoiceSearchSuffixes(value: string): string[] {
  const suffixes = new Set<string>();
  for (const word of invoiceSearchWords(value)) {
    const characters = Array.from(word);
    for (let index = 0; index < characters.length; index += 1) {
      suffixes.add(characters.slice(index).join(""));
    }
  }
  return [...suffixes];
}

function normalizedInput(input: GenerateInvoiceDto): GenerateInvoiceDto {
  return {
    invoiceDate: input.invoiceDate,
    businessName: input.businessName.trim(),
    businessAddress: input.businessAddress.trim(),
    customerDetails: input.customerDetails?.trim() || "",
    currency: input.currency.trim(),
    lineItems: input.lineItems.map((item) => ({
      description: item.description.trim(),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountType: item.discountType,
      discountValue: item.discountValue,
    })),
  };
}

function hydrate(row: RowDataPacket): StoredInvoice {
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    invoiceDate: row.invoiceDate,
    businessName: row.businessName,
    businessAddress: row.businessAddress,
    customerDetails: row.customerDetails,
    currency: row.currency,
    lineItems:
      typeof row.lineItems === "string"
        ? JSON.parse(row.lineItems)
        : row.lineItems,
    lineAmounts:
      typeof row.lineAmounts === "string"
        ? JSON.parse(row.lineAmounts)
        : row.lineAmounts,
    totalAmount: String(row.totalAmount),
    paymentDetails: row.paymentDetails,
    paymentNote: row.paymentNote,
    version: Number(row.version),
    createdAt: Number(row.createdAt),
    updatedAt: Number(row.updatedAt),
    createdByUserId: row.createdByUserId,
    updatedByUserId: row.updatedByUserId,
  };
}

@Injectable()
export class InvoicesService {
  constructor(
    @Inject("MYSQL_POOL") private readonly pool: Pool,
    private readonly calculator: InvoiceCalculator,
    private readonly renderer: InvoiceRendererService,
  ) {}

  private async completeBusinessAddress(address: string): Promise<string> {
    if (businessEmailFromAddress(address))
      return addressWithBusinessEmail(address);
    const [rows] = await this.pool.query<RowDataPacket[]>(
      "SELECT `settings` FROM `AppSettings` LIMIT 1",
    );
    const raw = rows[0]?.settings;
    const settings = typeof raw === "string" ? JSON.parse(raw) : raw;
    return addressWithBusinessEmail(address, configuredBusinessEmail(settings));
  }

  private async writeWords(
    connection: PoolConnection,
    invoiceId: string,
    input: GenerateInvoiceDto,
    invoiceNumber?: string,
  ) {
    const pairs = [
      ...invoiceSearchSuffixes(input.customerDetails || "").map((word) => [
        "C",
        word,
        invoiceId,
      ]),
      ...invoiceSearchSuffixes(
        input.lineItems.map((item) => item.description).join(" "),
      ).map((word) => ["I", word, invoiceId]),
      ...(invoiceNumber
        ? Array.from(invoiceNumber.toLowerCase()).map((_, index) => [
            "N",
            invoiceNumber.toLowerCase().slice(index),
            invoiceId,
          ])
        : []),
    ];
    for (let start = 0; start < pairs.length; start += 500) {
      await connection.query(
        "INSERT INTO `InvoiceSearchWords` (`kind`, `word`, `invoiceId`) VALUES ?",
        [pairs.slice(start, start + 500)],
      );
    }
  }

  async findOne(id: string): Promise<StoredInvoice> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ${selection} FROM \`Invoices\` WHERE id = ?`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException("Invoice not found");
    return hydrate(rows[0]);
  }

  private async findByCreationKey(
    key: string,
  ): Promise<(StoredInvoice & { creationHash: string }) | null> {
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT ${selection}, creationHash FROM \`Invoices\` WHERE creationKey = ?`,
      [key],
    );
    return rows[0]
      ? { ...hydrate(rows[0]), creationHash: rows[0].creationHash }
      : null;
  }

  async render(invoice: StoredInvoice): Promise<Buffer> {
    const lines = invoice.lineItems.map((line, index) => ({
      ...line,
      discountAmount: new Decimal(invoice.lineAmounts[index].discountAmount),
      lineTotal: new Decimal(invoice.lineAmounts[index].lineTotal),
    }));
    return this.renderer.render({
      ...invoice,
      reference: invoice.invoiceNumber,
      lines,
      total: new Decimal(invoice.totalAmount),
    });
  }

  async create(
    input: GenerateInvoiceDto,
    userId: string,
    creationKey?: string,
  ): Promise<{ invoice: StoredInvoice; buffer: Buffer }> {
    const key = creationKey || randomUUID();
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(key))
      throw new BadRequestException("Invalid idempotency key");
    const snapshot = normalizedInput(input);
    const hash = createHash("sha256")
      .update(JSON.stringify(snapshot))
      .digest("hex");
    const existing = await this.findByCreationKey(key);
    if (existing) {
      if (existing.creationHash !== hash)
        throw new ConflictException(
          "This request key was already used for a different invoice",
        );
      return { invoice: existing, buffer: await this.render(existing) };
    }
    snapshot.businessAddress = await this.completeBusinessAddress(
      snapshot.businessAddress,
    );
    const { lines, total } = this.calculator.calculate(snapshot.lineItems);
    const now = Date.now();
    const invoice: StoredInvoice = {
      ...snapshot,
      id: randomUUID(),
      invoiceNumber: `INV-${snapshot.invoiceDate.replace(
        /-/g,
        "",
      )}-${randomBytes(6).toString("hex").toUpperCase()}`,
      totalAmount: total.toFixed(2),
      lineAmounts: lines.map((line) => ({
        discountAmount: line.discountAmount.toFixed(2),
        lineTotal: line.lineTotal.toFixed(2),
      })),
      paymentDetails: INVOICE_PAYMENT_DETAILS,
      paymentNote: INVOICE_PAYMENT_NOTE,
      version: 1,
      createdAt: now,
      updatedAt: now,
      createdByUserId: userId,
      updatedByUserId: userId,
    };
    const buffer = await this.render(invoice);
    const connection = await this.pool.getConnection();
    let duplicateError: unknown;
    try {
      await connection.beginTransaction();
      await connection.query(
        `INSERT INTO \`Invoices\` (id, invoiceNumber, invoiceDate, businessName, businessAddress,
        customerDetails, currency, lineItems, lineAmounts, totalAmount, paymentDetails, paymentNote, creationKey, creationHash,
        \`version\`, createdByUserId, updatedByUserId, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          invoice.id,
          invoice.invoiceNumber,
          invoice.invoiceDate,
          invoice.businessName,
          invoice.businessAddress,
          invoice.customerDetails,
          invoice.currency,
          JSON.stringify(invoice.lineItems),
          JSON.stringify(invoice.lineAmounts),
          invoice.totalAmount,
          invoice.paymentDetails,
          invoice.paymentNote,
          key,
          hash,
          invoice.version,
          userId,
          userId,
          now,
          now,
        ],
      );
      await this.writeWords(
        connection,
        invoice.id,
        snapshot,
        invoice.invoiceNumber,
      );
      await connection.commit();
      return { invoice, buffer };
    } catch (error) {
      await connection.rollback();
      if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
      duplicateError = error;
    } finally {
      connection.release();
    }
    const prior = await this.findByCreationKey(key);
    if (prior) {
      if (prior.creationHash !== hash)
        throw new ConflictException(
          "This request key was already used for a different invoice",
        );
      return { invoice: prior, buffer: await this.render(prior) };
    }
    throw duplicateError;
  }

  async update(
    id: string,
    input: UpdateInvoiceDto,
    userId: string,
  ): Promise<StoredInvoice> {
    const snapshot = normalizedInput(input);
    snapshot.businessAddress = await this.completeBusinessAddress(
      snapshot.businessAddress,
    );
    const { lines, total } = this.calculator.calculate(snapshot.lineItems);
    const lineAmounts = lines.map((line) => ({
      discountAmount: line.discountAmount.toFixed(2),
      lineTotal: line.lineTotal.toFixed(2),
    }));
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.query<ResultSetHeader>(
        `UPDATE \`Invoices\` SET invoiceDate = ?, businessName = ?,
        businessAddress = ?, customerDetails = ?, currency = ?, lineItems = ?, lineAmounts = ?, totalAmount = ?,
        \`version\` = \`version\` + 1, updatedAt = ?, updatedByUserId = ? WHERE id = ? AND \`version\` = ?`,
        [
          snapshot.invoiceDate,
          snapshot.businessName,
          snapshot.businessAddress,
          snapshot.customerDetails,
          snapshot.currency,
          JSON.stringify(snapshot.lineItems),
          JSON.stringify(lineAmounts),
          total.toFixed(2),
          Date.now(),
          userId,
          id,
          input.version,
        ],
      );
      if (!result.affectedRows) {
        const [rows] = await connection.query<RowDataPacket[]>(
          "SELECT id FROM `Invoices` WHERE id = ?",
          [id],
        );
        if (!rows.length) throw new NotFoundException("Invoice not found");
        throw new ConflictException(
          "This invoice was changed by another user. Reload it before saving your changes.",
        );
      }
      await connection.query(
        "DELETE FROM `InvoiceSearchWords` WHERE invoiceId = ? AND kind IN ('C', 'I')",
        [id],
      );
      await this.writeWords(connection, id, snapshot);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    return this.findOne(id);
  }

  async list(query: Query) {
    validateKeys(query, [
      "customer",
      "item",
      "invoiceDate",
      "dateFrom",
      "dateTo",
      "invoiceNumber",
      "totalAmount",
      "page",
      "pageSize",
    ]);
    const { page, pageSize } = pagination(query, 10);
    const clauses: string[] = [];
    const values: Array<string | number> = [];
    for (const [field, kind] of [
      ["customer", "C"],
      ["item", "I"],
    ]) {
      const value = text(query, field);
      if (!value) continue;
      if (value.length > 200)
        throw new BadRequestException(`${field} search is too long`);
      const words = invoiceSearchWords(value);
      if (!words.length)
        throw new BadRequestException(
          `${field} search must contain letters or numbers`,
        );
      for (const word of words) {
        clauses.push(
          "EXISTS (SELECT 1 FROM `InvoiceSearchWords` s WHERE s.kind = ? AND s.word LIKE ? AND s.invoiceId = i.id)",
        );
        values.push(kind, `${word}%`);
      }
    }
    for (const [field, operator] of [
      ["invoiceDate", "="],
      ["dateFrom", ">="],
      ["dateTo", "<="],
    ]) {
      const value = text(query, field);
      if (!value) continue;
      const date = new Date(`${value}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value
      ) {
        throw new BadRequestException(`Invalid ${field}`);
      }
      clauses.push(`i.invoiceDate ${operator} ?`);
      values.push(value);
    }
    const number = text(query, "invoiceNumber");
    if (number) {
      if (number.length > 40)
        throw new BadRequestException("Invoice number is too long");
      clauses.push(
        "EXISTS (SELECT 1 FROM `InvoiceSearchWords` s WHERE s.kind = 'N' AND s.word LIKE ? ESCAPE '!' AND s.invoiceId = i.id)",
      );
      values.push(
        `${number.normalize("NFKC").toLowerCase().replace(/[!%_]/g, "!$&")}%`,
      );
    }
    const amount = text(query, "totalAmount");
    if (amount) {
      if (!/^\d{1,17}(?:\.\d{1,2})?$/.test(amount))
        throw new BadRequestException("Enter a valid total amount");
      clauses.push("i.totalAmount = ?");
      values.push(amount);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const [counts] = await this.pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS totalItems FROM \`Invoices\` i ${where}`,
      values,
    );
    const totalItems = Number(counts[0].totalItems);
    const [rows] = await this.pool.query<RowDataPacket[]>(
      `SELECT i.id, i.invoiceNumber,
      DATE_FORMAT(i.invoiceDate, '%Y-%m-%d') AS invoiceDate,
      SUBSTRING_INDEX(i.customerDetails, CHAR(10), 1) AS customerName,
      i.currency, CAST(i.totalAmount AS CHAR) AS totalAmount
      FROM \`Invoices\` i ${where} ORDER BY i.invoiceDate DESC, i.id DESC LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize],
    );
    const totalPages = Math.ceil(totalItems / pageSize);
    return {
      data: rows.map((row) => ({
        ...row,
        totalAmount: String(row.totalAmount),
      })),
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }
}
