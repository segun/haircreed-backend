CREATE TABLE IF NOT EXISTS `UserLoginAttempts` (
  `userId` CHAR(36) PRIMARY KEY,
  `failedAttempts` INT UNSIGNED NOT NULL,
  `cooldownUntil` BIGINT NULL,
  `lockedAt` BIGINT NULL,
  CONSTRAINT `fk_login_attempts_user` FOREIGN KEY (`userId`)
    REFERENCES `Users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;
