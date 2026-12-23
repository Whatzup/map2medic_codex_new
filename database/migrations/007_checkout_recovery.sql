-- Leave existing intents usable through their original confirmation flow.
SET @ddl = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='checkout_intents' AND column_name='context_hash'),
  'SELECT 1', 'ALTER TABLE checkout_intents ADD COLUMN context_hash CHAR(64) NULL, ADD COLUMN requested_method VARCHAR(24) NULL, ADD INDEX unlinked_by_user (user_id,booking_id,created_at)');
PREPARE recovery FROM @ddl;
EXECUTE recovery;
DEALLOCATE PREPARE recovery;
