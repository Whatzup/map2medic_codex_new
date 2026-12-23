-- Apply once on an isolated copy before enabling checkout. Existing payments are unchanged.
CREATE TABLE IF NOT EXISTS checkout_intents (
  receipt CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  invoice_hash CHAR(64) NOT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  gateway_order VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
  payment_id VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
  booking_id VARCHAR(255) UNIQUE,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX pending_owner(user_id,created_at)
) ENGINE=InnoDB;
ALTER TABLE bookings ALTER COLUMN payment_status SET DEFAULT 'pending';
