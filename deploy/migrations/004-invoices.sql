CREATE TABLE IF NOT EXISTS `Invoices` (
  `id` CHAR(36) NOT NULL PRIMARY KEY,
  `invoiceNumber` VARCHAR(40) NOT NULL,
  `invoiceDate` DATE NOT NULL,
  `businessName` VARCHAR(120) NOT NULL,
  `businessAddress` TEXT NOT NULL,
  `customerDetails` TEXT NOT NULL,
  `currency` VARCHAR(8) NOT NULL,
  `lineItems` JSON NOT NULL,
  `lineAmounts` JSON NOT NULL,
  `totalAmount` DECIMAL(19,2) NOT NULL,
  `paymentDetails` TEXT NOT NULL,
  `paymentNote` TEXT NOT NULL,
  `creationKey` VARCHAR(100) NOT NULL,
  `creationHash` CHAR(64) NOT NULL,
  `version` INT NOT NULL DEFAULT 1,
  `createdByUserId` CHAR(36) NOT NULL,
  `updatedByUserId` CHAR(36) NOT NULL,
  `createdAt` BIGINT NOT NULL,
  `updatedAt` BIGINT NOT NULL,
  UNIQUE KEY `uq_invoice_number` (`invoiceNumber`),
  UNIQUE KEY `uq_invoice_creation_key` (`creationKey`),
  KEY `idx_invoice_date` (`invoiceDate`, `id`),
  KEY `idx_invoice_total` (`totalAmount`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Indexed suffixes support partial customer, item and invoice-number searches.
CREATE TABLE IF NOT EXISTS `InvoiceSearchWords` (
  `kind` CHAR(1) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `word` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `invoiceId` CHAR(36) NOT NULL,
  PRIMARY KEY (`kind`, `word`, `invoiceId`),
  KEY `idx_invoice_search_invoice` (`invoiceId`),
  CONSTRAINT `fk_invoice_search_invoice` FOREIGN KEY (`invoiceId`)
    REFERENCES `Invoices` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
