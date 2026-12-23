SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='bookings' AND column_name='scheduled_start'),'SELECT 1','ALTER TABLE bookings ADD COLUMN scheduled_start DATETIME NULL, ADD COLUMN requested_provider_id VARCHAR(255) NULL, ADD INDEX scheduled_due(status,scheduled_start)');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
