import { executeStmt, queryOne, withConnection } from '../db.ts';
import type { DbConnection } from '../db.ts';

let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

const DEFAULT_ADMIN_PERMISSIONS: Array<[string, string, string]> = [
  ['super_admin', 'overview', 'read'],
  ['super_admin', 'providers', 'read'],
  ['super_admin', 'providers', 'verify'],
  ['super_admin', 'providers', 'write'],
  ['super_admin', 'bookings', 'read'],
  ['super_admin', 'bookings', 'write'],
  ['super_admin', 'bookings', 'override'],
  ['super_admin', 'users', 'read'],
  ['super_admin', 'users', 'write'],
  ['super_admin', 'staff', 'read'],
  ['super_admin', 'staff', 'write'],
  ['super_admin', 'catalog', 'read'],
  ['super_admin', 'catalog', 'write'],
  ['super_admin', 'phi', 'read'],
  ['super_admin', 'audit_logs', 'read'],
  ['super_admin', 'feedback', 'read'],
  ['super_admin', 'payouts', 'approve'],
  ['clinical_verifier', 'overview', 'read'],
  ['clinical_verifier', 'providers', 'read'],
  ['clinical_verifier', 'providers', 'verify'],
  ['clinical_verifier', 'bookings', 'read'],
  ['clinical_verifier', 'phi', 'read'],
  ['clinical_verifier', 'feedback', 'read'],
  ['dispatch_ops', 'overview', 'read'],
  ['dispatch_ops', 'providers', 'read'],
  ['dispatch_ops', 'bookings', 'read'],
  ['dispatch_ops', 'bookings', 'write'],
  ['dispatch_ops', 'bookings', 'override'],
  ['dispatch_ops', 'users', 'read'],
  ['dispatch_ops', 'feedback', 'read'],
  ['finance_admin', 'overview', 'read'],
  ['finance_admin', 'providers', 'read'],
  ['finance_admin', 'providers', 'verify'],
  ['finance_admin', 'bookings', 'read'],
  ['finance_admin', 'catalog', 'read'],
  ['finance_admin', 'catalog', 'write'],
  ['finance_admin', 'payouts', 'approve'],
  ['support_agent', 'overview', 'read'],
  ['support_agent', 'bookings', 'read'],
  ['support_agent', 'users', 'read'],
  ['support_agent', 'feedback', 'read'],
];

async function columnExists(
  conn: DbConnection,
  tableName: string,
  columnName: string
): Promise<boolean> {
  const row = await queryOne(
    conn,
    `SELECT 1 AS ok
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1;`,
    [tableName, columnName]
  );
  return Boolean(row);
}

async function addColumnIfMissing(
  conn: DbConnection,
  tableName: string,
  columnName: string,
  ddlFragment: string
): Promise<void> {
  if (!(await columnExists(conn, tableName, columnName))) {
    await executeStmt(conn, `ALTER TABLE \`${tableName}\` ADD COLUMN ${ddlFragment};`);
  }
}

export async function ensureAdminSchema(force = false): Promise<void> {
  // Only the explicitly targeted migration runner calls with force=true.
  if (!force) return;
  if (schemaReady && !force) return;
  if (schemaPromise && !force) return schemaPromise;

  schemaPromise = (async () => {
    await withConnection(async (conn) => {
      await addColumnIfMissing(
        conn,
        'users',
        'admin_role',
        "`admin_role` ENUM('super_admin','clinical_verifier','dispatch_ops','finance_admin','support_agent') NULL DEFAULT NULL AFTER `role`"
      );
      await addColumnIfMissing(
        conn,
        'users',
        'account_status',
        "`account_status` ENUM('active','suspended','deactivated') NOT NULL DEFAULT 'active' AFTER `admin_role`"
      );
      await addColumnIfMissing(
        conn,
        'users',
        'password_hash',
        '`password_hash` VARCHAR(255) NULL DEFAULT NULL AFTER `account_status`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'totp_secret',
        '`totp_secret` VARCHAR(64) NULL DEFAULT NULL AFTER `password_hash`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'is_2fa_enabled',
        '`is_2fa_enabled` TINYINT(1) NOT NULL DEFAULT 0 AFTER `totp_secret`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'suspended_reason',
        '`suspended_reason` TEXT NULL AFTER `is_2fa_enabled`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'suspended_at',
        '`suspended_at` DATETIME NULL DEFAULT NULL AFTER `suspended_reason`'
      );
      await addColumnIfMissing(
        conn,
        'users',
        'last_login_at',
        '`last_login_at` DATETIME NULL DEFAULT NULL AFTER `suspended_at`'
      );

      const hadVerificationStatus = await columnExists(
        conn,
        'providers',
        'verification_status'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'verification_status',
        "`verification_status` ENUM('unverified','pending_review','under_review','approved','rejected','suspended') NOT NULL DEFAULT 'pending_review' AFTER `total_reviews`"
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'verified_by',
        '`verified_by` VARCHAR(255) NULL DEFAULT NULL AFTER `verification_status`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'verified_at',
        '`verified_at` DATETIME NULL DEFAULT NULL AFTER `verified_by`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'rejection_reason',
        '`rejection_reason` TEXT NULL AFTER `verified_at`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'license_expires_at',
        '`license_expires_at` DATE NULL DEFAULT NULL AFTER `rejection_reason`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'commission_rate_pct',
        '`commission_rate_pct` DECIMAL(5,2) NOT NULL DEFAULT 15.00 AFTER `license_expires_at`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'cash_credit_limit_paise',
        '`cash_credit_limit_paise` BIGINT NOT NULL DEFAULT 500000 AFTER `commission_rate_pct`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'is_dispatch_eligible',
        '`is_dispatch_eligible` TINYINT(1) NOT NULL DEFAULT 0 AFTER `verification_status`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'profile_photo_url',
        '`profile_photo_url` VARCHAR(500) NULL DEFAULT NULL AFTER `avatar`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'years_experience',
        '`years_experience` INT NOT NULL DEFAULT 0 AFTER `experience_years`'
      );

      if (!hadVerificationStatus) {
        await executeStmt(
          conn,
          `UPDATE providers p
           SET p.verification_status = 'approved',
               p.verified_at = COALESCE(p.verified_at, NOW())
           WHERE EXISTS (
             SELECT 1 FROM provider_skills ps WHERE ps.provider_id = p.id AND ps.is_verified = 1
           )
           OR EXISTS (
             SELECT 1 FROM provider_documents pd WHERE pd.provider_id = p.id AND pd.status = 'verified'
           );`
        );
      }

      await executeStmt(
        conn,
        `UPDATE providers
         SET years_experience = COALESCE(experience_years, 0)
         WHERE years_experience = 0 AND COALESCE(experience_years, 0) > 0;`
      );
      await executeStmt(
        conn,
        `UPDATE providers
         SET profile_photo_url = avatar
         WHERE profile_photo_url IS NULL
           AND avatar IS NOT NULL
           AND (avatar LIKE 'http%' OR avatar LIKE '/%');`
      );

      const credTableRow = await queryOne(
        conn,
        `SELECT COUNT(*) AS cnt
         FROM information_schema.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'provider_credentials';`
      );
      const hadCredentialsTable = Number(credTableRow?.cnt || 0) > 0;

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`provider_credentials\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`qualification_title\` VARCHAR(120) NULL DEFAULT NULL,
          \`council_name\` VARCHAR(150) NULL DEFAULT NULL,
          \`registration_number\` VARCHAR(100) NULL DEFAULT NULL,
          \`government_id_type\` ENUM('AADHAAR','PAN','PASSPORT','DRIVING_LICENSE') NULL DEFAULT NULL,
          \`government_id_masked\` VARCHAR(32) NULL DEFAULT NULL,
          \`police_verification_status\` ENUM('NOT_SUBMITTED','PENDING','VERIFIED','REJECTED') NOT NULL DEFAULT 'NOT_SUBMITTED',
          \`license_doc_url\` VARCHAR(500) NULL DEFAULT NULL,
          \`gov_id_doc_url\` VARCHAR(500) NULL DEFAULT NULL,
          \`police_doc_url\` VARCHAR(500) NULL DEFAULT NULL,
          \`issue_date\` DATE NULL DEFAULT NULL,
          \`expiry_date\` DATE NULL DEFAULT NULL,
          \`verification_status\` ENUM('UNVERIFIED','PENDING_REVIEW','VERIFIED','EXPIRING_SOON','EXPIRED','REJECTED') NOT NULL DEFAULT 'UNVERIFIED',
          \`admin_remarks\` TEXT NULL,
          \`verified_at\` DATETIME NULL DEFAULT NULL,
          \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uk_prov_cred_provider\` (\`provider_id\`),
          UNIQUE KEY \`uk_prov_cred_provider_reg\` (\`provider_id\`, \`registration_number\`),
          KEY \`idx_prov_cred_expiry\` (\`expiry_date\`, \`verification_status\`),
          CONSTRAINT \`fk_prov_cred_provider\` FOREIGN KEY (\`provider_id\`) REFERENCES \`providers\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      if (!hadCredentialsTable) {
        await executeStmt(
          conn,
          `INSERT IGNORE INTO \`provider_credentials\` (
             provider_id, qualification_title, council_name, registration_number,
             expiry_date, verification_status, verified_at
           )
           SELECT
             p.id,
             COALESCE(NULLIF(TRIM(pp.qualifications), ''), NULLIF(TRIM(p.title), '')),
             NULLIF(TRIM(pp.issuing_body), ''),
             NULLIF(TRIM(pp.licence_number), ''),
             p.license_expires_at,
             CASE
               WHEN p.verification_status = 'rejected' THEN 'REJECTED'
               WHEN p.verification_status = 'approved' AND NULLIF(TRIM(pp.licence_number), '') IS NOT NULL THEN
                 CASE
                   WHEN p.license_expires_at IS NOT NULL AND p.license_expires_at < CURDATE() THEN 'EXPIRED'
                   WHEN p.license_expires_at IS NOT NULL AND DATEDIFF(p.license_expires_at, CURDATE()) BETWEEN 0 AND 30 THEN 'EXPIRING_SOON'
                   ELSE 'VERIFIED'
                 END
               WHEN NULLIF(TRIM(pp.licence_number), '') IS NOT NULL THEN 'PENDING_REVIEW'
               ELSE 'UNVERIFIED'
             END,
             p.verified_at
           FROM providers p
           LEFT JOIN provider_profiles pp ON pp.user_id = p.user_id;`
        );
        await executeStmt(
          conn,
          `UPDATE providers p
           JOIN provider_credentials pc ON pc.provider_id = p.id
           SET p.is_dispatch_eligible = CASE
             WHEN pc.verification_status IN ('VERIFIED', 'EXPIRING_SOON')
              AND NULLIF(TRIM(pc.registration_number), '') IS NOT NULL
              AND (pc.expiry_date IS NULL OR pc.expiry_date >= CURDATE())
             THEN 1
             ELSE 0
           END;`
        );
      }

      await addColumnIfMissing(
        conn,
        'provider_documents',
        'document_expiry_date',
        '`document_expiry_date` DATE NULL DEFAULT NULL AFTER `expiry_date`'
      );
      await addColumnIfMissing(
        conn,
        'provider_documents',
        'reviewed_by',
        '`reviewed_by` VARCHAR(255) NULL DEFAULT NULL AFTER `document_expiry_date`'
      );
      await addColumnIfMissing(
        conn,
        'provider_documents',
        'reviewed_at',
        '`reviewed_at` DATETIME NULL DEFAULT NULL AFTER `reviewed_by`'
      );
      await addColumnIfMissing(
        conn,
        'provider_documents',
        'review_notes',
        '`review_notes` TEXT NULL AFTER `reviewed_at`'
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`admin_permissions\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`role_name\` VARCHAR(64) NOT NULL,
          \`resource\` VARCHAR(64) NOT NULL,
          \`action\` VARCHAR(64) NOT NULL,
          \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uk_admin_perm_role_res_act\` (\`role_name\`, \`resource\`, \`action\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      for (const [roleName, resource, action] of DEFAULT_ADMIN_PERMISSIONS) {
        await executeStmt(
          conn,
          'INSERT IGNORE INTO `admin_permissions` (`role_name`, `resource`, `action`) VALUES (?, ?, ?);',
          [roleName, resource, action]
        );
      }

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`admin_audit_logs\` (
          \`id\` VARCHAR(255) NOT NULL,
          \`actor_user_id\` VARCHAR(255) NULL,
          \`actor_role\` VARCHAR(64) NOT NULL,
          \`action\` VARCHAR(100) NOT NULL,
          \`target_type\` VARCHAR(64) NOT NULL,
          \`target_id\` VARCHAR(255) NOT NULL,
          \`before_state\` JSON NULL,
          \`after_state\` JSON NULL,
          \`reason\` TEXT NULL,
          \`ip_address\` VARCHAR(45) NULL,
          \`user_agent\` VARCHAR(255) NULL,
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_audit_target\` (\`target_type\`, \`target_id\`),
          KEY \`idx_audit_actor_created\` (\`actor_user_id\`, \`created_at\`),
          CONSTRAINT \`fk_audit_actor_user\` FOREIGN KEY (\`actor_user_id\`) REFERENCES \`users\` (\`uid\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`provider_bank_accounts\` (
          \`id\` VARCHAR(255) NOT NULL,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`account_holder_name\` VARCHAR(255) NOT NULL,
          \`account_number_masked\` VARCHAR(64) NOT NULL,
          \`account_number_encrypted\` TEXT NULL,
          \`ifsc_code\` VARCHAR(32) NOT NULL,
          \`upi_id\` VARCHAR(120) NULL,
          \`pan_number\` VARCHAR(32) NOT NULL,
          \`penny_drop_status\` ENUM('pending','verified','failed') NOT NULL DEFAULT 'pending',
          \`verified_by\` VARCHAR(255) NULL,
          \`verified_at\` DATETIME NULL,
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uk_prov_bank_provider\` (\`provider_id\`),
          CONSTRAINT \`fk_prov_bank_provider\` FOREIGN KEY (\`provider_id\`) REFERENCES \`providers\` (\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_prov_bank_verified_by\` FOREIGN KEY (\`verified_by\`) REFERENCES \`users\` (\`uid\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`provider_verification_logs\` (
          \`id\` VARCHAR(255) NOT NULL,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`document_id\` VARCHAR(255) NULL,
          \`previous_status\` VARCHAR(64) NULL,
          \`new_status\` VARCHAR(64) NOT NULL,
          \`actor_user_id\` VARCHAR(255) NULL,
          \`notes\` TEXT NULL,
          \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_prov_verif_provider\` (\`provider_id\`, \`created_at\`),
          CONSTRAINT \`fk_verif_log_provider\` FOREIGN KEY (\`provider_id\`) REFERENCES \`providers\` (\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_verif_log_doc\` FOREIGN KEY (\`document_id\`) REFERENCES \`provider_documents\` (\`id\`) ON DELETE SET NULL,
          CONSTRAINT \`fk_verif_log_actor\` FOREIGN KEY (\`actor_user_id\`) REFERENCES \`users\` (\`uid\`) ON DELETE SET NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      // Phase 2: Provider radius, pause/queue controls, base location, weekly shifts, decline logs, and queued bookings
      await addColumnIfMissing(
        conn,
        'providers',
        'service_radius_km',
        '`service_radius_km` DECIMAL(4,1) NOT NULL DEFAULT 8.0 AFTER `distance_km`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'pause_new_requests',
        '`pause_new_requests` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_available`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'accept_queued_visits',
        '`accept_queued_visits` TINYINT(1) NOT NULL DEFAULT 1 AFTER `pause_new_requests`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'base_latitude',
        '`base_latitude` DECIMAL(10,7) NULL DEFAULT NULL AFTER `accept_queued_visits`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'base_longitude',
        '`base_longitude` DECIMAL(10,7) NULL DEFAULT NULL AFTER `base_latitude`'
      );
      await addColumnIfMissing(
        conn,
        'providers',
        'base_locality_label',
        '`base_locality_label` VARCHAR(160) NULL DEFAULT NULL AFTER `base_longitude`'
      );

      await addColumnIfMissing(
        conn,
        'bookings',
        'is_queued_followup',
        '`is_queued_followup` TINYINT(1) NOT NULL DEFAULT 0 AFTER `request_expires_at`'
      );
      await addColumnIfMissing(
        conn,
        'bookings',
        'preceding_booking_id',
        '`preceding_booking_id` VARCHAR(255) NULL DEFAULT NULL AFTER `is_queued_followup`'
      );
      await addColumnIfMissing(
        conn,
        'bookings',
        'category',
        '`category` VARCHAR(100) NULL DEFAULT "Clinical Care" AFTER `service_name`'
      );
      await addColumnIfMissing(
        conn,
        'bookings',
        'estimated_queue_start_at',
        '`estimated_queue_start_at` DATETIME NULL DEFAULT NULL AFTER `preceding_booking_id`'
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`provider_shifts\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`day_of_week\` TINYINT NOT NULL,
          \`is_active\` TINYINT(1) NOT NULL DEFAULT 1,
          \`start_time\` TIME NOT NULL DEFAULT '08:00:00',
          \`end_time\` TIME NOT NULL DEFAULT '20:00:00',
          \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uk_prov_shift_day\` (\`provider_id\`, \`day_of_week\`),
          KEY \`idx_prov_shift_active\` (\`provider_id\`, \`day_of_week\`, \`is_active\`),
          CONSTRAINT \`fk_prov_shift_provider\` FOREIGN KEY (\`provider_id\`) REFERENCES \`providers\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`dispatch_decline_logs\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`booking_id\` VARCHAR(255) NOT NULL,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`dispatch_mode\` ENUM('AUTO_ASSIGN','MANUAL_SELECT','QUEUED_NEXT') NOT NULL DEFAULT 'AUTO_ASSIGN',
          \`action_type\` ENUM('DECLINED','TIMED_OUT') NOT NULL DEFAULT 'DECLINED',
          \`decline_reason_code\` ENUM('DISTANCE_TOO_FAR','MISSING_EQUIPMENT','ON_BREAK_SHIFT_END','SKILL_MISMATCH','OTHER','TIMEOUT') NOT NULL DEFAULT 'TIMEOUT',
          \`decline_note\` VARCHAR(255) NULL DEFAULT NULL,
          \`distance_km\` DECIMAL(5,2) NULL DEFAULT NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_decline_booking\` (\`booking_id\`, \`provider_id\`),
          KEY \`idx_decline_provider_created\` (\`provider_id\`, \`created_at\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      // Phase 3: Sterile kit checklists, mid-visit add-ons, and doctor/SOS escalations
      await addColumnIfMissing(
        conn,
        'bookings',
        'family_member_id',
        '`family_member_id` VARCHAR(255) NULL DEFAULT NULL AFTER `patient_id`'
      );
      await addColumnIfMissing(
        conn,
        'bookings',
        'addon_total_amount',
        '`addon_total_amount` DECIMAL(10,2) NOT NULL DEFAULT 0.00 AFTER `total_amount`'
      );
      await addColumnIfMissing(
        conn,
        'bookings',
        'final_total_amount',
        '`final_total_amount` DECIMAL(10,2) NULL DEFAULT NULL AFTER `addon_total_amount`'
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`booking_kit_checks\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`booking_id\` VARCHAR(255) NOT NULL,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`item_key\` VARCHAR(64) NOT NULL,
          \`item_label\` VARCHAR(120) NOT NULL,
          \`is_confirmed\` TINYINT(1) NOT NULL DEFAULT 0,
          \`confirmed_at\` DATETIME NULL DEFAULT NULL,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uk_bk_item\` (\`booking_id\`, \`item_key\`),
          KEY \`idx_bkc_prov\` (\`provider_id\`),
          KEY \`idx_bkc_booking\` (\`booking_id\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`booking_addon_requests\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`booking_id\` VARCHAR(255) NOT NULL,
          \`requested_by_provider_id\` VARCHAR(255) NOT NULL,
          \`service_id\` VARCHAR(255) NOT NULL,
          \`service_name_snapshot\` VARCHAR(160) NOT NULL,
          \`quantity\` INT NOT NULL DEFAULT 1,
          \`unit_price\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
          \`total_price\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
          \`clinical_reason\` VARCHAR(255) NULL DEFAULT NULL,
          \`status\` ENUM('PENDING_PATIENT', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED') NOT NULL DEFAULT 'PENDING_PATIENT',
          \`responded_at\` DATETIME NULL DEFAULT NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_bar_booking\` (\`booking_id\`),
          KEY \`idx_bar_provider\` (\`requested_by_provider_id\`),
          KEY \`idx_bar_status\` (\`booking_id\`, \`status\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`visit_escalations\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`booking_id\` VARCHAR(255) NOT NULL,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`escalation_type\` ENUM('DOCTOR_CONSULT', 'LONE_WORKER_SOS') NOT NULL,
          \`severity\` ENUM('ROUTINE', 'URGENT', 'CRITICAL') NOT NULL DEFAULT 'URGENT',
          \`vitals_snapshot_json\` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
          \`provider_note\` TEXT NULL DEFAULT NULL,
          \`latitude\` DECIMAL(10,7) NULL DEFAULT NULL,
          \`longitude\` DECIMAL(10,7) NULL DEFAULT NULL,
          \`status\` ENUM('OPEN', 'ACKNOWLEDGED', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
          \`assigned_admin_or_doctor\` VARCHAR(120) NULL DEFAULT NULL,
          \`resolved_at\` DATETIME NULL DEFAULT NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          KEY \`idx_ve_booking\` (\`booking_id\`),
          KEY \`idx_ve_provider\` (\`provider_id\`),
          KEY \`idx_ve_type_status\` (\`escalation_type\`, \`status\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      // Phase 4: Provider Bank/Tax extensions, Provider Ledger Entries & Payout Requests
      await addColumnIfMissing(
        conn,
        'provider_bank_accounts',
        'bank_name',
        '`bank_name` VARCHAR(120) NULL DEFAULT NULL AFTER `account_holder_name`'
      );
      await addColumnIfMissing(
        conn,
        'provider_bank_accounts',
        'pan_number_masked',
        '`pan_number_masked` VARCHAR(20) NULL DEFAULT NULL AFTER `pan_number`'
      );
      await addColumnIfMissing(
        conn,
        'provider_bank_accounts',
        'verification_status',
        "`verification_status` ENUM('NOT_ADDED','PENDING_REVIEW','VERIFIED','REJECTED') NOT NULL DEFAULT 'PENDING_REVIEW' AFTER `penny_drop_status`"
      );
      await addColumnIfMissing(
        conn,
        'provider_bank_accounts',
        'updated_at',
        '`updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`'
      );

      // Ensure bank account columns allow NULL for UPI-only payout setups
      await executeStmt(
        conn,
        `ALTER TABLE \`provider_bank_accounts\`
         MODIFY COLUMN \`account_number_masked\` VARCHAR(64) NULL DEFAULT NULL,
         MODIFY COLUMN \`ifsc_code\` VARCHAR(32) NULL DEFAULT NULL,
         MODIFY COLUMN \`pan_number\` VARCHAR(32) NULL DEFAULT NULL;`
      );

      await executeStmt(
        conn,
        `UPDATE \`provider_bank_accounts\`
         SET \`verification_status\` = CASE
           WHEN \`penny_drop_status\` = 'verified' THEN 'VERIFIED'
           WHEN \`penny_drop_status\` = 'failed' THEN 'REJECTED'
           ELSE 'PENDING_REVIEW'
         END
         WHERE \`verification_status\` = 'PENDING_REVIEW' AND \`penny_drop_status\` IN ('verified', 'failed');`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`provider_ledger_entries\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`booking_id\` VARCHAR(255) NULL DEFAULT NULL,
          \`payout_request_id\` INT NULL DEFAULT NULL,
          \`entry_type\` ENUM('VISIT_CREDIT','ADDON_CREDIT','PLATFORM_COMMISSION','TDS_DEDUCTION','PAYOUT_DEBIT','ADJUSTMENT') NOT NULL,
          \`gross_amount\` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
          \`commission_rate_pct\` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
          \`net_amount\` DECIMAL(10,2) NOT NULL,
          \`settlement_status\` ENUM('PENDING','AVAILABLE','PAID','REVERSED') NOT NULL DEFAULT 'AVAILABLE',
          \`description\` VARCHAR(255) NULL DEFAULT NULL,
          \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (\`id\`),
          UNIQUE KEY \`uk_prov_ledger_dedup\` (\`provider_id\`, \`booking_id\`, \`entry_type\`),
          KEY \`idx_prov_ledger_prov_created\` (\`provider_id\`, \`created_at\`),
          KEY \`idx_prov_ledger_status\` (\`provider_id\`, \`settlement_status\`),
          CONSTRAINT \`fk_prov_ledger_provider\` FOREIGN KEY (\`provider_id\`) REFERENCES \`providers\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );

      await executeStmt(
        conn,
        `CREATE TABLE IF NOT EXISTS \`provider_payout_requests\` (
          \`id\` INT NOT NULL AUTO_INCREMENT,
          \`provider_id\` VARCHAR(255) NOT NULL,
          \`amount\` DECIMAL(10,2) NOT NULL,
          \`payout_method\` ENUM('UPI','BANK_TRANSFER') NOT NULL DEFAULT 'BANK_TRANSFER',
          \`destination_masked\` VARCHAR(120) NOT NULL,
          \`status\` ENUM('REQUESTED','PROCESSING','PAID','FAILED','REJECTED') NOT NULL DEFAULT 'REQUESTED',
          \`utr_reference\` VARCHAR(100) NULL DEFAULT NULL,
          \`failure_reason\` VARCHAR(255) NULL DEFAULT NULL,
          \`requested_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          \`processed_at\` DATETIME NULL DEFAULT NULL,
          PRIMARY KEY (\`id\`),
          KEY \`idx_prov_payout_prov_req\` (\`provider_id\`, \`requested_at\`),
          KEY \`idx_prov_payout_status\` (\`status\`),
          CONSTRAINT \`fk_prov_payout_provider\` FOREIGN KEY (\`provider_id\`) REFERENCES \`providers\` (\`id\`) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
      );
    });
    schemaReady = true;
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });

  return schemaPromise;
}
