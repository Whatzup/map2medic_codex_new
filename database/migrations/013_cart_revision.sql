SET @ddl=IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='cart_items' AND column_name='revision'),'SELECT 1','ALTER TABLE cart_items ADD COLUMN revision BIGINT UNSIGNED NOT NULL DEFAULT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
