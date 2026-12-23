import { executeStmt, queryOne, withConnection } from '../db.ts';
import type { DbConnection } from '../db.ts';

let authSchemaReady = false;
let authSchemaPromise: Promise<void> | null = null;

async function columnInfo(
  conn: DbConnection,
  tableName: string,
  columnName: string
): Promise<{ exists: boolean; isNullable: string; columnType: string }> {
  const row = await queryOne(
    conn,
    `SELECT IS_NULLABLE AS is_nullable, COLUMN_TYPE AS column_type
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1;`,
    [tableName, columnName]
  );
  if (!row) {
    return { exists: false, isNullable: 'YES', columnType: '' };
  }
  return {
    exists: true,
    isNullable: String(row.is_nullable || 'YES'),
    columnType: String(row.column_type || ''),
  };
}

async function addColumnIfMissing(
  conn: DbConnection,
  tableName: string,
  columnName: string,
  ddlFragment: string
): Promise<void> {
  const info = await columnInfo(conn, tableName, columnName);
  if (!info.exists) {
    await executeStmt(conn, `ALTER TABLE \`${tableName}\` ADD COLUMN ${ddlFragment};`);
  }
}

async function addIndexIfMissing(
  conn: DbConnection,
  tableName: string,
  indexName: string,
  ddlFragment: string
): Promise<void> {
  const row = await queryOne(
    conn,
    `SELECT 1 AS ok
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND INDEX_NAME = ?
     LIMIT 1;`,
    [tableName, indexName]
  );
  if (!row) {
    await executeStmt(conn, `ALTER TABLE \`${tableName}\` ADD ${ddlFragment};`);
  }
}

export async function ensureAuthSchema(force = false): Promise<void> {
  // Only the explicitly targeted migration runner calls with force=true.
  if (!force) return;
  if (authSchemaReady && !force) return;
  if (authSchemaPromise && !force) return authSchemaPromise;

  authSchemaPromise = (async () => {
    await withConnection(async (conn) => {
      // Allow nullable email on users for mobile-only OTP/Firebase registrations while preserving uk_users_email uniqueness
      const emailMeta = await columnInfo(conn, 'users', 'email');
      if (emailMeta.exists && emailMeta.isNullable === 'NO') {
        await executeStmt(conn, 'ALTER TABLE `users` MODIFY COLUMN `email` VARCHAR(255) NULL DEFAULT NULL;');
      }

      await addColumnIfMissing(
        conn,
        'users',
        'whatsapp_opt_in',
        '`whatsapp_opt_in` TINYINT(1) NOT NULL DEFAULT 1 AFTER `phone`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'google_uid',
        '`google_uid` VARCHAR(128) NULL DEFAULT NULL AFTER `password_hash`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'apple_uid',
        '`apple_uid` VARCHAR(128) NULL DEFAULT NULL AFTER `google_uid`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'is_email_verified',
        '`is_email_verified` TINYINT(1) NOT NULL DEFAULT 0 AFTER `apple_uid`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'is_phone_verified',
        '`is_phone_verified` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_email_verified`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'failed_login_attempts',
        '`failed_login_attempts` INT NOT NULL DEFAULT 0 AFTER `is_phone_verified`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'locked_until',
        '`locked_until` DATETIME NULL DEFAULT NULL AFTER `failed_login_attempts`'
      );

      await addIndexIfMissing(conn, 'users', 'idx_users_phone', 'INDEX `idx_users_phone` (`phone`)');
      await addIndexIfMissing(conn, 'users', 'uk_users_google_uid', 'UNIQUE KEY `uk_users_google_uid` (`google_uid`)');
      await addIndexIfMissing(conn, 'users', 'uk_users_apple_uid', 'UNIQUE KEY `uk_users_apple_uid` (`apple_uid`)');

      // Upgrade auth_otps non-destructively to store multi-channel hashed OTPs + delivery tracking
      await addColumnIfMissing(
        conn,
        'auth_otps',
        'channel',
        "`channel` ENUM('email','whatsapp','sms') NOT NULL DEFAULT 'email' AFTER `identifier`"
      );
      await addColumnIfMissing(
        conn,
        'auth_otps',
        'otp_hash',
        '`otp_hash` VARCHAR(255) NULL DEFAULT NULL AFTER `otp_code`'
      );
      await addColumnIfMissing(
        conn,
        'auth_otps',
        'provider_message_id',
        '`provider_message_id` VARCHAR(128) NULL DEFAULT NULL AFTER `otp_hash`'
      );
      await addIndexIfMissing(
        conn,
        'auth_otps',
        'idx_otp_lookup',
        'INDEX `idx_otp_lookup` (`identifier`, `channel`, `is_used`, `expires_at`)'
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`whatsapp_message_logs\` (
          \`id\` BIGINT AUTO_INCREMENT PRIMARY KEY,
          \`recipient_phone\` VARCHAR(24) NOT NULL,
          \`template_name\` VARCHAR(100) NOT NULL,
          \`category\` ENUM('AUTHENTICATION', 'UTILITY', 'MARKETING') NOT NULL,
          \`wamid\` VARCHAR(128) NULL,
          \`status\` ENUM('sent', 'delivered', 'read', 'failed') DEFAULT 'sent',
          \`error_message\` TEXT NULL,
          \`created_at\` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX \`idx_wa_phone\` (\`recipient_phone\`),
          INDEX \`idx_wa_wamid\` (\`wamid\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      // Persistent primary address flag synchronized with is_default
      const isPrimaryMeta = await columnInfo(conn, 'user_addresses', 'is_primary');
      if (!isPrimaryMeta.exists) {
        await executeStmt(
          conn,
          'ALTER TABLE `user_addresses` ADD COLUMN `is_primary` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_default`;'
        );
        await executeStmt(
          conn,
          'UPDATE `user_addresses` SET `is_primary` = 1 WHERE `is_default` = 1;'
        );
      }
      await addIndexIfMissing(
        conn,
        'user_addresses',
        'idx_user_addresses_primary',
        'INDEX `idx_user_addresses_primary` (`user_id`, `is_primary`)'
      );

      // Expand patients.relationship_to_user to support explicit Father / Mother family profiles
      const relMeta = await columnInfo(conn, 'patients', 'relationship_to_user');
      if (relMeta.exists && !relMeta.columnType.toLowerCase().includes("'father'")) {
        await executeStmt(
          conn,
          "ALTER TABLE `patients` MODIFY COLUMN `relationship_to_user` ENUM('self','father','mother','parent','spouse','child','sibling','other') NOT NULL DEFAULT 'self';"
        );
      }

      // Structured file metadata columns on prescriptions
      await addColumnIfMissing(
        conn,
        'prescriptions',
        'file_url',
        '`file_url` VARCHAR(500) NULL DEFAULT NULL AFTER `instructions`'
      );
      await addColumnIfMissing(
        conn,
        'prescriptions',
        'file_name',
        '`file_name` VARCHAR(255) NULL DEFAULT NULL AFTER `file_url`'
      );

      // Single-record app feedback per (user_id, user_role)
      await addColumnIfMissing(
        conn,
        'app_feedback',
        'updated_at',
        '`updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`'
      );
      const fbIdxExists = await queryOne(
        conn,
        `SELECT 1 AS ok
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'app_feedback'
           AND INDEX_NAME = 'uk_app_feedback_user_role'
         LIMIT 1;`
      );
      if (!fbIdxExists) {
        const duplicate = await queryOne(conn,
          'SELECT 1 AS found FROM app_feedback GROUP BY user_id,user_role HAVING COUNT(*) > 1 LIMIT 1');
        if(duplicate) throw new Error('Review duplicate feedback before migration. No feedback removed.');
        await executeStmt(
          conn,
          'ALTER TABLE `app_feedback` ADD UNIQUE KEY `uk_app_feedback_user_role` (`user_id`, `user_role`);'
        );
      }
    });
    authSchemaReady = true;
  })().catch((err) => {
    authSchemaPromise = null;
    throw err;
  });

  return authSchemaPromise;
}
