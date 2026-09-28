CREATE TABLE IF NOT EXISTS `ReceiptNumberSequence` (
  `id` TINYINT NOT NULL PRIMARY KEY,
  `lastAllocated` BIGINT NOT NULL
) ENGINE=InnoDB;

INSERT INTO `ReceiptNumberSequence` (`id`, `lastAllocated`)
SELECT 1, COALESCE(MAX(`receiptNumber`), 0) FROM `Receipts`
ON DUPLICATE KEY UPDATE
  `lastAllocated` = GREATEST(`lastAllocated`, VALUES(`lastAllocated`));