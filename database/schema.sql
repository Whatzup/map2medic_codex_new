-- Map2Medic Hostinger MySQL 3NF Schema (1:1 aligned with live database & runtime SQL)
-- Engine: InnoDB | Charset: utf8mb4 | Collation: utf8mb4_unicode_ci

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------------
-- 1. Core Identity, Auth & Configuration Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `users` (
  `uid` varchar(255) NOT NULL,
  `email` varchar(255) DEFAULT NULL,
  `name` varchar(255) NOT NULL,
  `phone` varchar(100) DEFAULT NULL,
  `whatsapp_opt_in` tinyint(1) NOT NULL DEFAULT 1,
  `role` enum('patient','provider','admin') NOT NULL DEFAULT 'patient',
  `admin_role` enum('super_admin','clinical_verifier','dispatch_ops','finance_admin','support_agent') DEFAULT NULL,
  `account_status` enum('active','suspended','deactivated') NOT NULL DEFAULT 'active',
  `password_hash` varchar(255) DEFAULT NULL,
  `google_uid` varchar(128) DEFAULT NULL,
  `apple_uid` varchar(128) DEFAULT NULL,
  `is_email_verified` tinyint(1) NOT NULL DEFAULT 0,
  `is_phone_verified` tinyint(1) NOT NULL DEFAULT 0,
  `failed_login_attempts` int(11) NOT NULL DEFAULT 0,
  `locked_until` datetime DEFAULT NULL,
  `totp_secret` varchar(64) DEFAULT NULL,
  `is_2fa_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `suspended_reason` text DEFAULT NULL,
  `suspended_at` datetime DEFAULT NULL,
  `last_login_at` datetime DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`uid`),
  UNIQUE KEY `uk_users_email` (`email`),
  UNIQUE KEY `uk_users_google_uid` (`google_uid`),
  UNIQUE KEY `uk_users_apple_uid` (`apple_uid`),
  KEY `idx_users_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `auth_otps` (
  `id` varchar(64) NOT NULL,
  `identifier` varchar(120) NOT NULL,
  `channel` enum('email','whatsapp','sms') NOT NULL DEFAULT 'email',
  `otp_code` varchar(10) NOT NULL DEFAULT '******',
  `otp_hash` varchar(255) DEFAULT NULL,
  `provider_message_id` varchar(128) DEFAULT NULL,
  `expires_at` timestamp NOT NULL,
  `attempts` int(11) DEFAULT 0,
  `is_used` tinyint(1) DEFAULT 0,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_otp_lookup` (`identifier`,`channel`,`is_used`,`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `whatsapp_message_logs` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `recipient_phone` varchar(24) NOT NULL,
  `template_name` varchar(100) NOT NULL,
  `category` enum('AUTHENTICATION','UTILITY','MARKETING') NOT NULL,
  `wamid` varchar(128) DEFAULT NULL,
  `status` enum('sent','delivered','read','failed') DEFAULT 'sent',
  `error_message` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_wa_phone` (`recipient_phone`),
  KEY `idx_wa_wamid` (`wamid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_logins` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `login_at` datetime DEFAULT current_timestamp(),
  `ip_address` varchar(100) DEFAULT NULL,
  `user_agent` text DEFAULT NULL,
  `status` varchar(50) NOT NULL DEFAULT 'success',
  PRIMARY KEY (`id`),
  KEY `idx_user_logins_user` (`user_id`),
  CONSTRAINT `fk_user_logins_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_config` (
  `config_key` varchar(100) NOT NULL,
  `config_value` text NOT NULL,
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notification_templates` (
  `template_key` varchar(100) NOT NULL,
  `channel` enum('in_app','push_fcm','sms','whatsapp') NOT NULL DEFAULT 'in_app',
  `title_template` varchar(255) NOT NULL,
  `body_template` text NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`template_key`,`channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 2. Zones, Partners & Clinical Reference Catalogs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `service_zones` (
  `id` varchar(100) NOT NULL,
  `zone_name` varchar(255) NOT NULL,
  `city` varchar(100) NOT NULL DEFAULT 'Gurugram',
  `center_lat` decimal(10,7) NOT NULL,
  `center_lng` decimal(10,7) NOT NULL,
  `radius_km` decimal(5,2) NOT NULL DEFAULT 10.00,
  `base_eta_buffer_mins` int(11) NOT NULL DEFAULT 15,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `partner_hospitals` (
  `id` varchar(100) NOT NULL,
  `hospital_name` varchar(255) NOT NULL,
  `er_hotline_phone` varchar(100) NOT NULL,
  `address` text NOT NULL,
  `latitude` decimal(10,7) NOT NULL,
  `longitude` decimal(10,7) NOT NULL,
  `has_icu_beds_available` tinyint(1) NOT NULL DEFAULT 1,
  `has_cath_lab` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `partner_labs` (
  `id` varchar(100) NOT NULL,
  `lab_name` varchar(255) NOT NULL,
  `nabl_accreditation_no` varchar(100) NOT NULL,
  `contact_phone` varchar(100) NOT NULL,
  `address` text NOT NULL,
  `latitude` decimal(10,7) NOT NULL,
  `longitude` decimal(10,7) NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_categories` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `category_code` varchar(100) NOT NULL,
  `sub_category_name` varchar(100) NOT NULL,
  `consumer_group_title` varchar(150) DEFAULT NULL,
  `consumer_group_subtitle` varchar(255) DEFAULT NULL,
  `icon_slug` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_category_sub` (`category_code`,`sub_category_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `care_duration_plans` (
  `id` varchar(50) NOT NULL,
  `duration_name` varchar(100) NOT NULL,
  `layman_label` varchar(150) NOT NULL,
  `use_case_badge` varchar(100) NOT NULL,
  `pricing_mode` enum('base_price','flat_surcharge','percentage_discount') NOT NULL,
  `surcharge_inr` decimal(10,2) NOT NULL DEFAULT 0.00,
  `discount_pct` decimal(5,2) NOT NULL DEFAULT 0.00,
  `billing_days_multiplier` int(11) NOT NULL DEFAULT 1,
  `sort_order` int(11) NOT NULL DEFAULT 1,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `clinical_skills` (
  `id` varchar(100) NOT NULL,
  `skill_name` varchar(255) NOT NULL,
  `requires_license_verification` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `consumable_catalog` (
  `id` varchar(100) NOT NULL,
  `item_name` varchar(255) NOT NULL,
  `sku_code` varchar(100) NOT NULL,
  `item_type` enum('single_use_sterile','medication','rental_equipment') NOT NULL DEFAULT 'single_use_sterile',
  `unit_cost_inr` int(11) NOT NULL DEFAULT 0,
  `billable_price_inr` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_consumable_sku` (`sku_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pricing_rules` (
  `id` varchar(100) NOT NULL,
  `rule_name` varchar(255) NOT NULL,
  `rule_type` enum('platform_fee','night_surge','emergency_Immediate_fee','weekend_surcharge','distance_per_km') NOT NULL,
  `calculation_mode` enum('flat','percentage') NOT NULL DEFAULT 'flat',
  `amount_value` decimal(10,2) NOT NULL,
  `applicable_start_time` time DEFAULT NULL,
  `applicable_end_time` time DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_time_slots` (
  `id` varchar(100) NOT NULL,
  `slot_label` varchar(100) NOT NULL,
  `slot_type` enum('immediate','scheduled') NOT NULL DEFAULT 'scheduled',
  `start_hour` time DEFAULT NULL,
  `end_hour` time DEFAULT NULL,
  `surcharge_rule_id` varchar(100) DEFAULT NULL,
  `sort_order` int(11) NOT NULL DEFAULT 1,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `fk_bts_rule` (`surcharge_rule_id`),
  CONSTRAINT `fk_bts_rule` FOREIGN KEY (`surcharge_rule_id`) REFERENCES `pricing_rules` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 3. Service Catalog & Service Mapping Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `service_pricing` (
  `id` varchar(255) NOT NULL,
  `category_id` int(11) NOT NULL,
  `name` varchar(255) NOT NULL,
  `layman_title` varchar(255) DEFAULT NULL,
  `layman_subtitle` varchar(255) DEFAULT NULL,
  `price` int(11) NOT NULL,
  `base_amount_label` varchar(100) NOT NULL,
  `duration` varchar(100) NOT NULL,
  `service_type` varchar(100) NOT NULL,
  `description` text NOT NULL,
  `search_synonyms` text DEFAULT NULL,
  `popular` tinyint(1) DEFAULT 0,
  `requires_prescription` tinyint(1) DEFAULT 0,
  `is_price_on_request` tinyint(1) NOT NULL DEFAULT 0,
  `priority` varchar(50) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_service_pricing_category` (`category_id`),
  CONSTRAINT `fk_service_pricing_category` FOREIGN KEY (`category_id`) REFERENCES `service_categories` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_includes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `service_id` varchar(255) NOT NULL,
  `included_item` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_service_includes_service` (`service_id`),
  CONSTRAINT `fk_service_includes_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_allowed_durations` (
  `service_id` varchar(255) NOT NULL,
  `duration_plan_id` varchar(50) NOT NULL,
  `is_default_selection` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`service_id`,`duration_plan_id`),
  KEY `fk_sad_duration` (`duration_plan_id`),
  CONSTRAINT `fk_sad_duration` FOREIGN KEY (`duration_plan_id`) REFERENCES `care_duration_plans` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sad_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_checklist_templates` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `service_id` varchar(255) NOT NULL,
  `step_order` int(11) NOT NULL,
  `step_title` varchar(255) NOT NULL,
  `requires_photo_proof` tinyint(1) NOT NULL DEFAULT 0,
  `requires_vitals_entry` tinyint(1) NOT NULL DEFAULT 0,
  `is_mandatory` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_sct_service` (`service_id`),
  CONSTRAINT `fk_sct_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_required_consumables` (
  `service_id` varchar(255) NOT NULL,
  `consumable_id` varchar(100) NOT NULL,
  `qty_required` int(11) NOT NULL DEFAULT 1,
  `is_included_in_base_price` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`service_id`,`consumable_id`),
  KEY `fk_src_consumable` (`consumable_id`),
  CONSTRAINT `fk_src_consumable` FOREIGN KEY (`consumable_id`) REFERENCES `consumable_catalog` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_src_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `service_required_skills` (
  `service_id` varchar(255) NOT NULL,
  `skill_id` varchar(100) NOT NULL,
  `minimum_proficiency` enum('junior','experienced','specialist') NOT NULL DEFAULT 'junior',
  PRIMARY KEY (`service_id`,`skill_id`),
  KEY `idx_srs_skill` (`skill_id`),
  CONSTRAINT `fk_srs_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_srs_skill` FOREIGN KEY (`skill_id`) REFERENCES `clinical_skills` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `symptom_triage_map` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `symptom_keyword` varchar(255) NOT NULL,
  `patient_prompt_question` varchar(255) NOT NULL,
  `recommended_service_id` varchar(255) NOT NULL,
  `urgency_level` enum('routine','urgent','critical_er') NOT NULL DEFAULT 'routine',
  `sort_order` int(11) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `fk_stm_service` (`recommended_service_id`),
  CONSTRAINT `fk_stm_service` FOREIGN KEY (`recommended_service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `vital_reference_ranges` (
  `vital_code` varchar(50) NOT NULL,
  `display_name` varchar(100) NOT NULL,
  `unit` varchar(30) NOT NULL,
  `min_normal` decimal(6,2) NOT NULL,
  `max_normal` decimal(6,2) NOT NULL,
  `critical_low` decimal(6,2) NOT NULL,
  `critical_high` decimal(6,2) NOT NULL,
  `auto_suggest_service_id` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`vital_code`),
  KEY `fk_vrr_service` (`auto_suggest_service_id`),
  CONSTRAINT `fk_vrr_service` FOREIGN KEY (`auto_suggest_service_id`) REFERENCES `service_pricing` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 4. Patients, Addresses, Providers & Credentials
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `user_addresses` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `geofence_zone_id` varchar(100) DEFAULT NULL,
  `label` varchar(50) NOT NULL DEFAULT 'HOME',
  `full_address` text NOT NULL,
  `landmark` varchar(255) DEFAULT NULL,
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `lift_availability` varchar(100) DEFAULT NULL,
  `is_default` tinyint(1) NOT NULL DEFAULT 0,
  `is_primary` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_user_addresses_user` (`user_id`),
  KEY `idx_user_addresses_primary` (`user_id`,`is_primary`),
  KEY `idx_user_addresses_zone` (`geofence_zone_id`),
  CONSTRAINT `fk_user_addresses_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_addresses_zone` FOREIGN KEY (`geofence_zone_id`) REFERENCES `service_zones` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `patients` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `relationship_to_user` enum('self','father','mother','parent','spouse','child','sibling','other') NOT NULL DEFAULT 'self',
  `patient_full_name` varchar(255) NOT NULL,
  `avatar` mediumtext DEFAULT NULL,
  `gender` varchar(50) DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `blood_group` varchar(20) DEFAULT NULL,
  `emergency_contact_name` varchar(255) DEFAULT NULL,
  `emergency_contact_relationship` varchar(100) DEFAULT NULL,
  `emergency_contact_phone` varchar(100) DEFAULT NULL,
  `mobility_status` varchar(100) DEFAULT NULL,
  `recently_discharged` varchar(100) DEFAULT NULL,
  `medical_notes` text DEFAULT NULL,
  `insurance_provider` varchar(255) DEFAULT NULL,
  `insurance_policy_number` varchar(100) DEFAULT NULL,
  `is_primary_profile` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_patients_user` (`user_id`),
  CONSTRAINT `fk_patients_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `patient_allergies` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` varchar(255) NOT NULL,
  `allergen` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_patient_allergen` (`patient_id`,`allergen`),
  CONSTRAINT `fk_patient_allergies_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `providers` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `title` varchar(255) NOT NULL,
  `avatar` mediumtext DEFAULT NULL,
  `experience_years` int(11) DEFAULT 1,
  `distance_km` decimal(5,2) DEFAULT 2.00,
  `eta_minutes` int(11) DEFAULT 20,
  `is_available` tinyint(1) DEFAULT 1,
  `current_location_name` varchar(255) DEFAULT 'Metro District',
  `hourly_rate` int(11) DEFAULT 50,
  `bio` text DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `average_rating` decimal(3,2) DEFAULT NULL,
  `total_reviews` int(11) NOT NULL DEFAULT 0,
  `verification_status` enum('unverified','pending_review','under_review','approved','rejected','suspended') NOT NULL DEFAULT 'pending_review',
  `verified_by` varchar(255) DEFAULT NULL,
  `verified_at` datetime DEFAULT NULL,
  `rejection_reason` text DEFAULT NULL,
  `license_expires_at` date DEFAULT NULL,
  `commission_rate_pct` decimal(5,2) NOT NULL DEFAULT 15.00,
  `cash_credit_limit_paise` bigint(20) NOT NULL DEFAULT 500000,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_providers_user` (`user_id`),
  CONSTRAINT `fk_providers_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_profiles` (
  `id` varchar(64) NOT NULL,
  `user_id` varchar(64) NOT NULL,
  `profession` varchar(64) DEFAULT 'nurse',
  `licence_number` varchar(64) DEFAULT NULL,
  `issuing_body` varchar(120) DEFAULT NULL,
  `qualifications` text DEFAULT NULL,
  `years_of_experience` int(11) DEFAULT 2,
  `credential_doc_url` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_badges` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `provider_id` varchar(255) NOT NULL,
  `badge_name` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_provider_badge` (`provider_id`,`badge_name`),
  CONSTRAINT `fk_provider_badges_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_documents` (
  `id` varchar(255) NOT NULL,
  `provider_id` varchar(255) DEFAULT NULL,
  `patient_id` varchar(255) DEFAULT NULL,
  `doc_type` varchar(100) NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `uploaded_at` datetime NOT NULL DEFAULT current_timestamp(),
  `status` varchar(50) NOT NULL DEFAULT 'pending_review',
  `rejection_reason` text DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `document_expiry_date` date DEFAULT NULL,
  `reviewed_by` varchar(255) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `review_notes` text DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_provider_docs_provider` (`provider_id`),
  KEY `idx_provider_docs_patient` (`patient_id`),
  CONSTRAINT `fk_provider_docs_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_provider_docs_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_skills` (
  `provider_id` varchar(255) NOT NULL,
  `skill_id` varchar(100) NOT NULL,
  `proficiency_level` enum('junior','experienced','specialist') NOT NULL DEFAULT 'experienced',
  `is_verified` tinyint(1) NOT NULL DEFAULT 0,
  `verified_at` datetime DEFAULT NULL,
  PRIMARY KEY (`provider_id`,`skill_id`),
  KEY `idx_ps_skill` (`skill_id`),
  CONSTRAINT `fk_ps_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ps_skill` FOREIGN KEY (`skill_id`) REFERENCES `clinical_skills` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_schedules` (
  `id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `day_of_week` int(11) NOT NULL,
  `start_time` time NOT NULL,
  `end_time` time NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_provider_schedules_provider` (`provider_id`),
  CONSTRAINT `fk_provider_schedules_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_kit_inventory` (
  `provider_id` varchar(255) NOT NULL,
  `consumable_id` varchar(100) NOT NULL,
  `quantity_in_hand` int(11) NOT NULL DEFAULT 0,
  `batch_number` varchar(100) DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `last_restocked_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`provider_id`,`consumable_id`),
  KEY `fk_pki_consumable` (`consumable_id`),
  CONSTRAINT `fk_pki_consumable` FOREIGN KEY (`consumable_id`) REFERENCES `consumable_catalog` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pki_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 5. Cart, Bookings, Dispatch & Operational Visit Lifecycle
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `cart_items` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `service_id` varchar(255) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_cart_user_service` (`user_id`,`service_id`),
  KEY `idx_cart_service` (`service_id`),
  CONSTRAINT `fk_cart_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cart_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `bookings` (
  `id` varchar(255) NOT NULL,
  `patient_id` varchar(255) DEFAULT NULL,
  `provider_id` varchar(255) DEFAULT NULL,
  `address_id` varchar(255) DEFAULT NULL,
  `scheduled_date` date NOT NULL,
  `time_slot` varchar(100) NOT NULL,
  `status` varchar(50) NOT NULL DEFAULT 'confirmed',
  `platform_fee` int(11) NOT NULL DEFAULT 5,
  `discount` int(11) NOT NULL DEFAULT 0,
  `payment_method` varchar(50) NOT NULL DEFAULT 'card',
  `payment_status` varchar(50) NOT NULL DEFAULT 'pending',
  `medical_notes` text DEFAULT NULL,
  `intake_intent` varchar(255) DEFAULT NULL,
  `care_duration` varchar(100) DEFAULT NULL,
  `start_service_otp` varchar(20) DEFAULT NULL,
  `service_started_at` datetime DEFAULT NULL,
  `is_completed_by_provider` tinyint(1) DEFAULT 0,
  `completed_by_provider_at` datetime DEFAULT NULL,
  `is_completed_by_patient` tinyint(1) DEFAULT 0,
  `completed_by_patient_at` datetime DEFAULT NULL,
  `current_eta_minutes` int(11) DEFAULT 18,
  `created_at` datetime DEFAULT current_timestamp(),
  `booking_items` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`booking_items`)),
  `assignment_mode` enum('AUTO','MANUAL') NOT NULL DEFAULT 'AUTO',
  `total_amount` int(11) DEFAULT 0,
  `patient_name` varchar(255) DEFAULT NULL,
  `patient_phone` varchar(50) DEFAULT NULL,
  `delivery_address` text DEFAULT NULL,
  `provider_name` varchar(255) DEFAULT NULL,
  `service_name` varchar(255) DEFAULT NULL,
  `category` varchar(100) DEFAULT 'Clinical Care',
  `subtotal` int(11) DEFAULT 0,
  `cancelled_by` varchar(50) DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL,
  `cancel_reason` text DEFAULT NULL,
  `request_expires_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_bookings_patient` (`patient_id`),
  KEY `idx_bookings_provider` (`provider_id`),
  KEY `idx_bookings_address` (`address_id`),
  KEY `idx_bookings_provider_status_created` (`provider_id`(100),`status`,`created_at`),
  KEY `idx_bookings_status_created` (`status`,`created_at`),
  CONSTRAINT `fk_bookings_address` FOREIGN KEY (`address_id`) REFERENCES `user_addresses` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bookings_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bookings_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_live_locations` (
  `provider_id` varchar(255) NOT NULL,
  `latitude` decimal(10,7) NOT NULL,
  `longitude` decimal(10,7) NOT NULL,
  `heading_degrees` decimal(5,2) DEFAULT NULL,
  `speed_kmh` decimal(5,2) DEFAULT NULL,
  `battery_level` int(11) DEFAULT NULL,
  `duty_status` enum('offline','online_idle','dispatched','in_service') NOT NULL DEFAULT 'offline',
  `active_booking_id` varchar(255) DEFAULT NULL,
  `last_ping_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`provider_id`),
  KEY `idx_pll_status_coords` (`duty_status`,`latitude`,`longitude`),
  KEY `fk_pll_booking` (`active_booking_id`),
  CONSTRAINT `fk_pll_booking` FOREIGN KEY (`active_booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_pll_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_items` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `booking_id` varchar(255) NOT NULL,
  `service_id` varchar(255) NOT NULL,
  `item_type` enum('primary','addon') NOT NULL DEFAULT 'primary',
  `quantity` int(11) NOT NULL DEFAULT 1,
  `unit_price` int(11) NOT NULL,
  `status` varchar(50) NOT NULL DEFAULT 'Pending',
  PRIMARY KEY (`id`),
  KEY `idx_booking_items_booking` (`booking_id`),
  KEY `idx_booking_items_service` (`service_id`),
  CONSTRAINT `fk_booking_items_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_booking_items_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_otp_logs` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `booking_id` varchar(255) NOT NULL,
  `otp_purpose` enum('provider_arrival','start_service','complete_service','specimen_handover') NOT NULL,
  `otp_code` varchar(10) NOT NULL,
  `is_verified` tinyint(1) NOT NULL DEFAULT 0,
  `failed_attempts` int(11) NOT NULL DEFAULT 0,
  `expires_at` datetime NOT NULL,
  `verified_at` datetime DEFAULT NULL,
  `verified_lat` decimal(10,7) DEFAULT NULL,
  `verified_lng` decimal(10,7) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_otp_booking_purpose` (`booking_id`,`otp_purpose`),
  KEY `idx_otp_booking_ver` (`booking_id`(100),`is_verified`,`verified_at`),
  CONSTRAINT `fk_otp_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_requests` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `status` enum('PENDING','ACCEPTED','REJECTED','EXPIRED') NOT NULL DEFAULT 'PENDING',
  `requested_at` datetime NOT NULL DEFAULT current_timestamp(),
  `responded_at` datetime DEFAULT NULL,
  `expires_at` datetime NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_br_booking` (`booking_id`),
  KEY `idx_br_provider` (`provider_id`),
  KEY `idx_br_status` (`status`),
  CONSTRAINT `fk_br_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_br_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `visit_dispatch_attempts` (
  `id` varchar(255) NOT NULL,
  `visit_id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `attempt_number` int(11) NOT NULL DEFAULT 1,
  `pass_number` int(11) NOT NULL DEFAULT 1,
  `outcome` enum('pending','accepted','declined','timed_out') NOT NULL DEFAULT 'pending',
  `requested_at` datetime NOT NULL,
  `expires_at` datetime NOT NULL,
  `responded_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_vda_visit_outcome` (`visit_id`,`outcome`),
  KEY `idx_vda_provider_expires` (`provider_id`,`outcome`,`expires_at`),
  KEY `idx_vda_outcome_expires` (`outcome`,`expires_at`),
  KEY `idx_vda_provider_req` (`provider_id`(100),`requested_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `dispatch_logs` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `booking_id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `wave_number` int(11) NOT NULL DEFAULT 1,
  `distance_at_ping_km` decimal(5,2) NOT NULL,
  `estimated_eta_mins` int(11) NOT NULL,
  `offered_payout_amount` int(11) NOT NULL,
  `status` enum('pinged','accepted','declined','timed_out','cancelled') NOT NULL DEFAULT 'pinged',
  `rejection_reason` varchar(255) DEFAULT NULL,
  `pinged_at` datetime NOT NULL DEFAULT current_timestamp(),
  `responded_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_dispatch_booking` (`booking_id`),
  KEY `idx_dispatch_provider` (`provider_id`),
  CONSTRAINT `fk_dispatch_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_dispatch_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_status_history` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `booking_id` varchar(255) NOT NULL,
  `from_status` varchar(50) DEFAULT NULL,
  `to_status` varchar(50) NOT NULL,
  `changed_by_user_id` varchar(255) DEFAULT NULL,
  `changed_by_role` enum('patient','provider','system','admin') NOT NULL DEFAULT 'system',
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `reason_notes` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_bsh_booking` (`booking_id`),
  KEY `fk_bsh_user` (`changed_by_user_id`),
  CONSTRAINT `fk_bsh_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_bsh_user` FOREIGN KEY (`changed_by_user_id`) REFERENCES `users` (`uid`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `booking_checklist_items` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `booking_id` varchar(255) NOT NULL,
  `step_name` varchar(255) NOT NULL,
  `is_completed` tinyint(1) NOT NULL DEFAULT 0,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_checklist_booking` (`booking_id`),
  CONSTRAINT `fk_checklist_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 6. Clinical Records, Diagnostics, Consents, Emergency & Communications
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `patient_vitals_history` (
  `id` varchar(255) NOT NULL,
  `patient_id` varchar(255) NOT NULL,
  `booking_id` varchar(255) DEFAULT NULL,
  `blood_pressure_sys` int(11) DEFAULT NULL,
  `blood_pressure_dia` int(11) DEFAULT NULL,
  `heart_rate` int(11) DEFAULT NULL,
  `temperature_c` decimal(4,1) DEFAULT NULL,
  `spo2` int(11) DEFAULT NULL,
  `glucose_mg_dl` int(11) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `recorded_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_vitals_patient` (`patient_id`),
  KEY `idx_vitals_booking` (`booking_id`),
  KEY `idx_vitals_booking_rec` (`booking_id`(100),`recorded_at`),
  CONSTRAINT `fk_vitals_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_vitals_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `prescriptions` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) DEFAULT NULL,
  `patient_id` varchar(255) NOT NULL,
  `provider_id` varchar(255) DEFAULT NULL,
  `medication_name` varchar(255) NOT NULL,
  `dosage` varchar(100) NOT NULL,
  `frequency` varchar(100) NOT NULL,
  `instructions` text DEFAULT NULL,
  `file_url` varchar(500) DEFAULT NULL,
  `file_name` varchar(255) DEFAULT NULL,
  `duration_days` int(11) DEFAULT 7,
  `issued_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_prescriptions_booking` (`booking_id`),
  KEY `idx_prescriptions_patient` (`patient_id`),
  KEY `idx_prescriptions_provider` (`provider_id`),
  CONSTRAINT `fk_prescriptions_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_prescriptions_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_prescriptions_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `patient_consents` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `patient_id` varchar(255) NOT NULL,
  `consent_version` varchar(50) NOT NULL DEFAULT 'v1.0-2026',
  `consent_text_snapshot` text NOT NULL,
  `signed_by_name` varchar(255) NOT NULL,
  `signer_relationship` varchar(100) NOT NULL DEFAULT 'Self',
  `signature_image_url` text DEFAULT NULL,
  `signer_ip_address` varchar(100) DEFAULT NULL,
  `signed_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_consent_booking` (`booking_id`),
  KEY `fk_consent_patient` (`patient_id`),
  CONSTRAINT `fk_consent_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_consent_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `reviews` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `rating` int(11) NOT NULL,
  `comment` text DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reviews_booking` (`booking_id`),
  CONSTRAINT `fk_reviews_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_feedback` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `user_role` enum('patient','provider') NOT NULL,
  `rating` tinyint(4) NOT NULL,
  `category` varchar(50) NOT NULL,
  `comment` text DEFAULT NULL,
  `app_version` varchar(32) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_app_feedback_user_role` (`user_id`,`user_role`),
  KEY `idx_app_feedback_role_rating` (`user_role`,`rating`),
  KEY `idx_app_feedback_user` (`user_id`),
  CONSTRAINT `fk_app_feedback_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `visit_reviews` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `patient_id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `rating` tinyint(4) NOT NULL,
  `tags` text DEFAULT NULL,
  `review_text` text DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_visit_reviews_booking` (`booking_id`),
  KEY `idx_visit_reviews_provider` (`provider_id`),
  KEY `idx_visit_reviews_patient` (`patient_id`),
  CONSTRAINT `fk_visit_reviews_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_visit_reviews_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_visit_reviews_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `care_messages` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) DEFAULT NULL,
  `sender_id` varchar(255) NOT NULL,
  `receiver_id` varchar(255) NOT NULL,
  `message` text NOT NULL,
  `is_read` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_messages_booking` (`booking_id`),
  KEY `idx_messages_sender` (`sender_id`),
  KEY `idx_messages_receiver` (`receiver_id`),
  CONSTRAINT `fk_messages_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_messages_receiver` FOREIGN KEY (`receiver_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE,
  CONSTRAINT `fk_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notifications` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `title` varchar(255) NOT NULL,
  `body` text NOT NULL,
  `type` varchar(50) NOT NULL DEFAULT 'general',
  `is_read` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user` (`user_id`),
  KEY `idx_notifications_user_read_created` (`user_id`(100),`is_read`,`created_at`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `ambulance_dispatches` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `destination_hospital_id` varchar(100) DEFAULT NULL,
  `ambulance_type` enum('BLS','ACLS','Neonatal','Patient_Transport') NOT NULL DEFAULT 'ACLS',
  `vehicle_registration_no` varchar(50) NOT NULL,
  `driver_name` varchar(255) NOT NULL,
  `driver_phone` varchar(100) NOT NULL,
  `paramedic_name` varchar(255) DEFAULT NULL,
  `er_pre_alert_sent` tinyint(1) NOT NULL DEFAULT 0,
  `er_handover_completed_at` datetime DEFAULT NULL,
  `er_receiving_doctor_name` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_amb_booking` (`booking_id`),
  KEY `fk_amb_hospital` (`destination_hospital_id`),
  CONSTRAINT `fk_amb_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_amb_hospital` FOREIGN KEY (`destination_hospital_id`) REFERENCES `partner_hospitals` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `teleconsult_sessions` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `escalated_by_provider_id` varchar(255) DEFAULT NULL,
  `supervising_doctor_id` varchar(255) NOT NULL,
  `room_provider` enum('agora','twilio','daily_co','webrtc') NOT NULL DEFAULT 'agora',
  `channel_name` varchar(255) NOT NULL,
  `recording_url` text DEFAULT NULL,
  `clinical_directives` text DEFAULT NULL,
  `started_at` datetime DEFAULT NULL,
  `ended_at` datetime DEFAULT NULL,
  `status` enum('waiting_for_doctor','live','completed','dropped') NOT NULL DEFAULT 'waiting_for_doctor',
  PRIMARY KEY (`id`),
  KEY `idx_teleconsult_booking` (`booking_id`),
  KEY `fk_tele_field_prov` (`escalated_by_provider_id`),
  KEY `fk_tele_doctor` (`supervising_doctor_id`),
  CONSTRAINT `fk_tele_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tele_doctor` FOREIGN KEY (`supervising_doctor_id`) REFERENCES `providers` (`id`),
  CONSTRAINT `fk_tele_field_prov` FOREIGN KEY (`escalated_by_provider_id`) REFERENCES `providers` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lab_samples` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `patient_id` varchar(255) NOT NULL,
  `collected_by_provider_id` varchar(255) NOT NULL,
  `partner_lab_id` varchar(100) NOT NULL,
  `barcode_uid` varchar(100) NOT NULL,
  `sample_type` enum('blood_edta','blood_serum','urine','nasal_swab','stool','biopsy') NOT NULL,
  `collection_temp_c` decimal(4,1) DEFAULT NULL,
  `chain_status` enum('collected','in_transit','received_at_lab','processing','report_ready','rejected_hemolyzed') NOT NULL DEFAULT 'collected',
  `collected_at` datetime NOT NULL DEFAULT current_timestamp(),
  `lab_received_at` datetime DEFAULT NULL,
  `lab_receiver_signature` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sample_barcode` (`barcode_uid`),
  KEY `idx_samples_booking` (`booking_id`),
  KEY `fk_samples_patient` (`patient_id`),
  KEY `fk_samples_provider` (`collected_by_provider_id`),
  KEY `fk_samples_lab` (`partner_lab_id`),
  CONSTRAINT `fk_samples_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_samples_lab` FOREIGN KEY (`partner_lab_id`) REFERENCES `partner_labs` (`id`),
  CONSTRAINT `fk_samples_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_samples_provider` FOREIGN KEY (`collected_by_provider_id`) REFERENCES `providers` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lab_reports` (
  `id` varchar(255) NOT NULL,
  `sample_id` varchar(255) NOT NULL,
  `patient_id` varchar(255) NOT NULL,
  `test_name` varchar(255) NOT NULL,
  `report_pdf_url` text NOT NULL,
  `is_critical_abnormal` tinyint(1) NOT NULL DEFAULT 0,
  `doctor_remarks` text DEFAULT NULL,
  `published_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_reports_patient` (`patient_id`),
  KEY `fk_reports_sample` (`sample_id`),
  CONSTRAINT `fk_reports_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_reports_sample` FOREIGN KEY (`sample_id`) REFERENCES `lab_samples` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 7. Payments, Payouts & Provider Earnings Ledger
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `payment_transactions` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `transaction_type` enum('initial_booking','mid_visit_addon','tip','refund') NOT NULL DEFAULT 'initial_booking',
  `gateway_name` enum('razorpay','phonepe','stripe','cash_on_visit') NOT NULL DEFAULT 'razorpay',
  `gateway_order_id` varchar(255) DEFAULT NULL,
  `gateway_payment_id` varchar(255) DEFAULT NULL,
  `payment_method` enum('upi','card','netbanking','wallet','cash') NOT NULL DEFAULT 'upi',
  `amount_inr` decimal(10,2) NOT NULL,
  `status` enum('initiated','captured','failed','refunded') NOT NULL DEFAULT 'initiated',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_pt_booking` (`booking_id`),
  KEY `fk_pt_user` (`user_id`),
  CONSTRAINT `fk_pt_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pt_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `payouts` (
  `id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `amount` int(11) NOT NULL,
  `status` varchar(50) NOT NULL DEFAULT 'completed',
  `payout_method` varchar(100) NOT NULL DEFAULT 'direct_deposit',
  `payout_date` datetime DEFAULT current_timestamp(),
  `transaction_ref` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_payouts_provider` (`provider_id`),
  CONSTRAINT `fk_payouts_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_earning_ledger` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `provider_id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `payout_id` varchar(255) DEFAULT NULL,
  `gross_service_amount` decimal(10,2) NOT NULL,
  `platform_commission_pct` decimal(5,2) NOT NULL DEFAULT 20.00,
  `platform_commission_amount` decimal(10,2) NOT NULL,
  `tds_deducted_amount` decimal(10,2) NOT NULL DEFAULT 0.00,
  `net_provider_earning` decimal(10,2) NOT NULL,
  `settlement_status` enum('unsettled','locked_in_payout','settled','clawed_back') NOT NULL DEFAULT 'unsettled',
  `earned_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ledger_booking_prov` (`booking_id`,`provider_id`),
  KEY `idx_ledger_provider_status` (`provider_id`,`settlement_status`),
  KEY `fk_ledger_payout` (`payout_id`),
  CONSTRAINT `fk_ledger_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ledger_payout` FOREIGN KEY (`payout_id`) REFERENCES `payouts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_ledger_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- 8. Views
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW `vw_booking_totals` AS
SELECT
  `b`.`id` AS `booking_id`,
  `b`.`patient_id` AS `patient_id`,
  `b`.`provider_id` AS `provider_id`,
  `b`.`scheduled_date` AS `scheduled_date`,
  `b`.`time_slot` AS `time_slot`,
  `b`.`status` AS `status`,
  COALESCE(SUM(`bi`.`quantity` * `bi`.`unit_price`), 0) AS `base_price`,
  `b`.`platform_fee` AS `platform_fee`,
  `b`.`discount` AS `discount`,
  COALESCE(SUM(`bi`.`quantity` * `bi`.`unit_price`), 0) + `b`.`platform_fee` - `b`.`discount` AS `total_amount`
FROM (`bookings` `b`
  LEFT JOIN `booking_items` `bi` ON (`b`.`id` = `bi`.`booking_id`))
GROUP BY `b`.`id`;

CREATE OR REPLACE VIEW `vw_consumer_service_catalog` AS
SELECT
  `s`.`id` AS `service_id`,
  `sc`.`consumer_group_title` AS `consumer_group_title`,
  `sc`.`icon_slug` AS `icon_slug`,
  `s`.`layman_title` AS `layman_title`,
  `s`.`layman_subtitle` AS `layman_subtitle`,
  `s`.`name` AS `clinical_service_name`,
  `sc`.`category_code` AS `category_code`,
  `sc`.`sub_category_name` AS `sub_category_name`,
  `s`.`priority` AS `priority`,
  `s`.`requires_prescription` AS `requires_prescription`,
  `s`.`is_price_on_request` AS `is_price_on_request`,
  `s`.`search_synonyms` AS `search_synonyms`,
  `cdp`.`id` AS `duration_plan_id`,
  `cdp`.`duration_name` AS `duration_name`,
  `cdp`.`layman_label` AS `duration_display_label`,
  `cdp`.`use_case_badge` AS `use_case_badge`,
  `sad`.`is_default_selection` AS `is_default_selection`,
  `s`.`price` AS `base_unit_price_inr`,
  CASE
    WHEN `s`.`is_price_on_request` = 1 THEN 0
    WHEN `cdp`.`pricing_mode` = 'base_price' THEN `s`.`price`
    WHEN `cdp`.`pricing_mode` = 'flat_surcharge' THEN `s`.`price` + `cdp`.`surcharge_inr`
    WHEN `cdp`.`pricing_mode` = 'percentage_discount' THEN ROUND(`s`.`price` * `cdp`.`billing_days_multiplier` * (1 - `cdp`.`discount_pct` / 100.0), 0)
  END AS `final_calculated_price_inr`
FROM (((`service_pricing` `s`
  JOIN `service_categories` `sc` ON (`s`.`category_id` = `sc`.`id`))
  JOIN `service_allowed_durations` `sad` ON (`s`.`id` = `sad`.`service_id`))
  JOIN `care_duration_plans` `cdp` ON (`sad`.`duration_plan_id` = `cdp`.`id`))
ORDER BY `sc`.`id`, `s`.`popular` DESC, `cdp`.`sort_order`;

CREATE OR REPLACE VIEW `vw_provider_summary` AS
SELECT
  `p`.`id` AS `provider_id`,
  `u`.`uid` AS `user_id`,
  `u`.`name` AS `name`,
  `u`.`email` AS `email`,
  `u`.`phone` AS `phone`,
  `p`.`title` AS `title`,
  TIMESTAMPDIFF(YEAR, `p`.`date_of_birth`, CURDATE()) AS `age`,
  `p`.`experience_years` AS `experience_years`,
  `p`.`hourly_rate` AS `hourly_rate`,
  `p`.`is_available` AS `is_available`,
  COALESCE(`p`.`average_rating`, ROUND(AVG(COALESCE(`vr`.`rating`, `r`.`rating`)), 2)) AS `rating`,
  GREATEST(`p`.`total_reviews`, COUNT(DISTINCT COALESCE(`vr`.`id`, `r`.`id`))) AS `review_count`,
  COUNT(DISTINCT CASE WHEN `b`.`status` = 'completed' THEN `b`.`id` END) AS `completed_visits`,
  COALESCE(
    (
      SELECT SUM(`pel`.`net_provider_earning`)
      FROM `provider_earning_ledger` `pel`
      WHERE `pel`.`provider_id` = `p`.`id` AND `pel`.`settlement_status` = 'unsettled'
    ),
    0.00
  ) AS `pending_payout`
FROM ((((`providers` `p`
  JOIN `users` `u` ON (`p`.`user_id` = `u`.`uid`))
  LEFT JOIN `bookings` `b` ON (`p`.`id` = `b`.`provider_id`))
  LEFT JOIN `visit_reviews` `vr` ON (`b`.`id` = `vr`.`booking_id`))
  LEFT JOIN `reviews` `r` ON (`b`.`id` = `r`.`booking_id`))
GROUP BY `p`.`id`;

-- ---------------------------------------------------------------------------
-- 9. Admin Governance, RBAC, Verification & Immutable Audit Logs
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `admin_permissions` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `role_name` varchar(64) NOT NULL,
  `resource` varchar(64) NOT NULL,
  `action` varchar(64) NOT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_admin_perm_role_res_act` (`role_name`,`resource`,`action`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `admin_audit_logs` (
  `id` varchar(255) NOT NULL,
  `actor_user_id` varchar(255) DEFAULT NULL,
  `actor_role` varchar(64) NOT NULL,
  `action` varchar(100) NOT NULL,
  `target_type` varchar(64) NOT NULL,
  `target_id` varchar(255) NOT NULL,
  `before_state` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`before_state`)),
  `after_state` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`after_state`)),
  `reason` text DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `user_agent` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_audit_target` (`target_type`,`target_id`),
  KEY `idx_audit_actor_created` (`actor_user_id`,`created_at`),
  CONSTRAINT `fk_audit_actor_user` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`uid`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_bank_accounts` (
  `id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `account_holder_name` varchar(255) NOT NULL,
  `account_number_masked` varchar(64) NOT NULL,
  `account_number_encrypted` text DEFAULT NULL,
  `ifsc_code` varchar(32) NOT NULL,
  `upi_id` varchar(120) DEFAULT NULL,
  `pan_number` varchar(32) NOT NULL,
  `penny_drop_status` enum('pending','verified','failed') NOT NULL DEFAULT 'pending',
  `verified_by` varchar(255) DEFAULT NULL,
  `verified_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_prov_bank_provider` (`provider_id`),
  CONSTRAINT `fk_prov_bank_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_prov_bank_verified_by` FOREIGN KEY (`verified_by`) REFERENCES `users` (`uid`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `provider_verification_logs` (
  `id` varchar(255) NOT NULL,
  `provider_id` varchar(255) NOT NULL,
  `document_id` varchar(255) DEFAULT NULL,
  `previous_status` varchar(64) DEFAULT NULL,
  `new_status` varchar(64) NOT NULL,
  `actor_user_id` varchar(255) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_prov_verif_provider` (`provider_id`,`created_at`),
  CONSTRAINT `fk_verif_log_actor` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`uid`) ON DELETE SET NULL,
  CONSTRAINT `fk_verif_log_doc` FOREIGN KEY (`document_id`) REFERENCES `provider_documents` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_verif_log_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
