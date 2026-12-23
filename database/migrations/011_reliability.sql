SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='bookings' AND column_name='location_frozen'),'SELECT 1','ALTER TABLE bookings ADD COLUMN location_frozen TINYINT NOT NULL DEFAULT 0, ADD COLUMN delivery_latitude DECIMAL(10,7) NULL, ADD COLUMN delivery_longitude DECIMAL(10,7) NULL');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
CREATE TABLE IF NOT EXISTS checkout_refunds (
 reference_id VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 receipt CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 amount_paise BIGINT UNSIGNED NOT NULL,
 state ENUM('SUBMITTING','PENDING','UNCERTAIN','PROCESSED','FAILED') NOT NULL,
 gateway_ref VARCHAR(100) UNIQUE,
 actor_uid VARCHAR(255) NOT NULL, reason VARCHAR(255) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX receipt_state(receipt,state), FOREIGN KEY(receipt) REFERENCES checkout_intents(receipt)
) ENGINE=InnoDB;
SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='checkout_intents' AND column_name='refunded_paise'),'SELECT 1','ALTER TABLE checkout_intents ADD COLUMN refunded_paise BIGINT UNSIGNED NOT NULL DEFAULT 0');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
