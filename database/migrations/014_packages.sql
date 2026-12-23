SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='checkout_intents' AND column_name='package_id'),'SELECT 1','ALTER TABLE checkout_intents ADD COLUMN package_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
CREATE TABLE IF NOT EXISTS care_packages (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 owner_uid VARCHAR(255) NOT NULL,receipt CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 service_id VARCHAR(255) NOT NULL,total_paise BIGINT UNSIGNED NOT NULL,fee_paise INT NOT NULL DEFAULT 3000,
 status ENUM('ACTIVE','REFUND_PENDING','CLOSED') NOT NULL DEFAULT 'ACTIVE',snapshot JSON NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,INDEX owner_packages(owner_uid,status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS package_redemptions (
 id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 package_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 slot_number INT NOT NULL,active_slot INT NULL,
 allocated_paise INT NOT NULL,fee_paise INT NOT NULL,
 booking_id VARCHAR(255) NULL UNIQUE,status ENUM('RESERVED','BOOKED','RETURNED') NOT NULL DEFAULT 'RESERVED',
 payload JSON NOT NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY request_once(package_id,request_key),UNIQUE KEY active_slot(package_id,active_slot),
 FOREIGN KEY(package_id) REFERENCES care_packages(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE booking_items MODIFY unit_price DECIMAL(10,2) NOT NULL;
ALTER TABLE payment_transactions MODIFY gateway_name ENUM('razorpay','phonepe','stripe','cash_on_visit','payu','package_credit') NOT NULL DEFAULT 'razorpay';
