SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='checkout_intents' AND column_name='is_mock'),'SELECT 1','ALTER TABLE checkout_intents ADD COLUMN is_mock TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN mock_outcome VARCHAR(16) NULL, ADD INDEX mock_owner(user_id,is_mock,created_at)');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
CREATE TABLE IF NOT EXISTS mock_checkout_reservations (
 user_id VARCHAR(255) PRIMARY KEY,
 receipt CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 snapshot JSON NOT NULL,
 state ENUM('CREATING','READY','UNCERTAIN','CAPTURED') NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (receipt) REFERENCES checkout_intents(receipt)
) ENGINE=InnoDB;
ALTER TABLE payment_transactions MODIFY gateway_name ENUM('razorpay','phonepe','stripe','cash_on_visit','payu','package_credit','mock') NOT NULL DEFAULT 'razorpay';
