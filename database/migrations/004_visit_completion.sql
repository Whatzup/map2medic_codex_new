SET @sql = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='bookings' AND column_name='complete_service_otp'),'SELECT 1','ALTER TABLE bookings ADD COLUMN complete_service_otp VARCHAR(20) NULL');
PREPARE migration FROM @sql;
EXECUTE migration;
DEALLOCATE PREPARE migration;
SET @sql = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='bookings' AND column_name='service_ended_at'),'SELECT 1','ALTER TABLE bookings ADD COLUMN service_ended_at DATETIME NULL');
PREPARE migration FROM @sql;
EXECUTE migration;
DEALLOCATE PREPARE migration;
