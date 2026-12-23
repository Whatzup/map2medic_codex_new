SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='bookings' AND column_name='checkin_otp_verified_at'),'SELECT 1','ALTER TABLE bookings ADD COLUMN checkin_otp_verified_at DATETIME NULL');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
UPDATE bookings b JOIN (
 SELECT booking_id,MIN(verified_at) verified_at FROM booking_otp_logs
 WHERE otp_purpose='start_service' AND is_verified=1 AND verified_at IS NOT NULL GROUP BY booking_id
) proof ON proof.booking_id=b.id
SET b.checkin_otp_verified_at=proof.verified_at WHERE b.checkin_otp_verified_at IS NULL;
