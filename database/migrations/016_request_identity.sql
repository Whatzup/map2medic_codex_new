SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='booking_intents' AND column_name='fingerprint_version'),'SELECT 1','ALTER TABLE booking_intents ADD COLUMN fingerprint_version INT NOT NULL DEFAULT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
