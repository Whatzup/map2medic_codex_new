-- ============================================================================
-- Map2Medic - Ultimate Unified Enterprise 3NF Database Schema
-- Includes: Normalized 3NF Architecture, Consumer-Friendly UI Groups & Layman Titles,
-- Search Synonyms (Hinglish/Everyday terms), Duration Pricing Matrix, Live Dispatch,
-- Kit Inventory, Teleconsultations, Lab Chain-of-Custody, & Financial Ledgers.
-- Database: u822437904_map2medic
-- Server Compatibility: MariaDB 11.x / MySQL 8.x
-- ============================================================================

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

-- ============================================================================
-- 1. CORE CONFIGURATION, IDENTITY & GEOFENCING ZONES
-- ============================================================================

CREATE TABLE `app_config` (
  `config_key` varchar(100) NOT NULL,
  `config_value` text NOT NULL,
  `updated_at` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `app_config` (`config_key`, `config_value`) VALUES
('max_dispatch_radius_km', '15.0'),
('default_platform_fee_inr', '30'),
('otp_expiry_minutes', '15'),
('support_hotline', '+91-124-4000000');

CREATE TABLE `users` (
  `uid` varchar(255) NOT NULL,
  `email` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `phone` varchar(100) DEFAULT NULL,
  `role` enum('patient','provider','admin') NOT NULL DEFAULT 'patient',
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`uid`),
  UNIQUE KEY `uk_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `users` (`uid`, `email`, `name`, `phone`, `role`, `created_at`) VALUES
('usr-1793031809995-fb3ed', 'patient@gmail.com', 'Mr. Patient', '9906666452', 'patient', '2026-10-26 16:23:30'),
('usr-1793032322336-3q32f', 'doctor@gmail.com', 'Mr Doctor', '6005545074', 'provider', '2026-10-26 16:32:02'),
('usr-1793274384830', 'sick@gmail.com', 'Mr Sick Patient', '9999999999', 'patient', '2026-10-29 11:46:24'),
('usr-1793274797871', 'sharma@gmail.com', 'Mrs Sharma', '7777777777', 'patient', '2026-10-29 11:53:17');

CREATE TABLE `service_zones` (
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

INSERT INTO `service_zones` (`id`, `zone_name`, `city`, `center_lat`, `center_lng`, `radius_km`, `base_eta_buffer_mins`, `is_active`) VALUES
('zone-ggn-dlf3', 'DLF Phase 3 & Cyber City', 'Gurugram', 28.4900000, 77.0950000, 8.00, 15, 1),
('zone-ggn-sohna', 'Sohna & South Gurugram (Sec 35/36)', 'Gurugram', 28.2486000, 77.0638000, 12.00, 20, 1);

CREATE TABLE `user_addresses` (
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
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_user_addresses_user` (`user_id`),
  KEY `idx_user_addresses_zone` (`geofence_zone_id`),
  CONSTRAINT `fk_user_addresses_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_addresses_zone` FOREIGN KEY (`geofence_zone_id`) REFERENCES `service_zones` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `user_addresses` (`id`, `user_id`, `geofence_zone_id`, `label`, `full_address`, `landmark`, `latitude`, `longitude`, `lift_availability`, `is_default`, `created_at`) VALUES
('addr-usr-1793031809995', 'usr-1793031809995-fb3ed', 'zone-ggn-dlf3', 'HOME', 'B12 DLF Phase 3, Gurugram', 'RBS Hospital', 28.4912000, 77.0945000, NULL, 1, '2026-10-26 16:23:30'),
('addr-usr-1793032322336', 'usr-1793032322336-3q32f', 'zone-ggn-sohna', 'WORK', 'Sarenas Sohna', NULL, 28.2510000, 77.0650000, NULL, 1, '2026-10-26 16:32:02'),
('addr-usr-1793274384830', 'usr-1793274384830', 'zone-ggn-sohna', 'HOME', 'B25 1F SG 2&3 Sohna Gurugram', NULL, 28.2480000, 77.0640000, NULL, 1, '2026-10-29 11:46:24'),
('addr-usr-1793274797871', 'usr-1793274797871', 'zone-ggn-dlf3', 'HOME', 'S27/S Block Gurugram', NULL, 28.4885000, 77.0980000, NULL, 1, '2026-10-29 11:53:17');

CREATE TABLE `user_logins` (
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

INSERT INTO `user_logins` (`id`, `user_id`, `login_at`, `ip_address`, `user_agent`, `status`) VALUES
('log-1793270833767-8yo3', 'usr-1793031809995-fb3ed', '2026-10-29 10:47:13', '::ffff:127.0.0.1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36', 'success'),
('log-1793273629267-rqzo', 'usr-1793031809995-fb3ed', '2026-10-29 11:33:49', '::ffff:127.0.0.1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36', 'success'),
('log-1793274205452-yc7z', 'usr-1793031809995-fb3ed', '2026-10-29 11:43:25', '::ffff:127.0.0.1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36', 'success'),
('log-1793302220576-jv8m', 'usr-1793031809995-fb3ed', '2026-10-29 19:30:20', '::ffff:127.0.0.1', 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36', 'success');

-- ============================================================================
-- 2. PATIENTS, HOUSEHOLD PROFILES & CLINICAL ATTRIBUTES
-- ============================================================================

CREATE TABLE `patients` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `relationship_to_user` enum('self','parent','spouse','child','sibling','other') NOT NULL DEFAULT 'self',
  `patient_full_name` varchar(255) NOT NULL,
  `gender` varchar(50) DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `blood_group` varchar(20) DEFAULT NULL,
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

INSERT INTO `patients` (`id`, `user_id`, `relationship_to_user`, `patient_full_name`, `gender`, `date_of_birth`, `blood_group`, `emergency_contact_phone`, `mobility_status`, `recently_discharged`, `medical_notes`, `insurance_provider`, `insurance_policy_number`, `is_primary_profile`, `created_at`) VALUES
('pat-usr-1793031809995-fb3ed', 'usr-1793031809995-fb3ed', 'self', 'Mr. Patient', 'Male', '1960-06-12', NULL, '9906666452', 'ambulatory', 'no', 'Ambulance coordination (x1)', NULL, NULL, 1, '2026-10-26 16:23:30'),
('pat-usr-1793274384830', 'usr-1793274384830', 'self', 'Mr Sick Patient', 'Male', '1995-06-12', 'O+', '+91 98765 00000', NULL, NULL, 'Mild hypertension, Regular wellness checkups', 'Star Health Premier', 'SHP-2026-9921', 1, '2026-10-29 11:46:25'),
('pat-usr-1793274797871', 'usr-1793274797871', 'self', 'Mrs Sharma', 'Female', '1970-06-30', 'O+', '+91 98765 00000', NULL, NULL, 'Mild hypertension, Regular wellness checkups', 'Star Health Premier', 'SHP-2026-9921', 1, '2026-10-29 11:53:18');

CREATE TABLE `patient_allergies` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` varchar(255) NOT NULL,
  `allergen` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_patient_allergen` (`patient_id`, `allergen`),
  CONSTRAINT `fk_patient_allergies_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `patient_allergies` (`patient_id`, `allergen`) VALUES
('pat-usr-1793274384830', 'Penicillin'),
('pat-usr-1793274384830', 'Sulfa drugs'),
('pat-usr-1793274797871', 'Penicillin'),
('pat-usr-1793274797871', 'Sulfa drugs');

-- ============================================================================
-- 3. PROVIDERS, SKILLS, BADGES, SCHEDULES & KIT INVENTORY
-- ============================================================================

CREATE TABLE `providers` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `title` varchar(255) NOT NULL,
  `avatar` text DEFAULT NULL,
  `experience_years` int(11) DEFAULT 1,
  `distance_km` decimal(5,2) DEFAULT 2.00,
  `eta_minutes` int(11) DEFAULT 20,
  `is_available` tinyint(1) DEFAULT 1,
  `current_location_name` varchar(255) DEFAULT 'Metro District',
  `hourly_rate` int(11) DEFAULT 50,
  `bio` text DEFAULT NULL,
  `date_of_birth` date DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_providers_user` (`user_id`),
  CONSTRAINT `fk_providers_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `providers` (`id`, `user_id`, `title`, `avatar`, `experience_years`, `distance_km`, `eta_minutes`, `is_available`, `current_location_name`, `hourly_rate`, `bio`, `date_of_birth`, `created_at`) VALUES
('prov-mvph5ehz', 'usr-1793032322336-3q32f', 'Licensed Physiotherapist (DPT), Orthopedics', NULL, 9, 1.50, 20, 1, 'Sarenas Sohna', 100, 'Licensed Physiotherapist (DPT), Orthopedics providing sterile home healthcare visits and clinical procedures.', '2000-07-18', '2026-10-26 16:32:02');

CREATE TABLE `clinical_skills` (
  `id` varchar(100) NOT NULL,
  `skill_name` varchar(255) NOT NULL,
  `requires_license_verification` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `clinical_skills` (`id`, `skill_name`, `requires_license_verification`) VALUES
('skl-iv-cannulation', 'IV Cannulation & Infusion', 1),
('skl-wound-debridement', 'Advanced Wound Care & Dressing', 1),
('skl-catheterization', 'Urinary Catheterization (Foley)', 1),
('skl-ryles-tube', 'Nasogastric (Ryle\'\'s) Tube Management', 1),
('skl-tracheostomy', 'Tracheostomy & Airway Suctioning', 1),
('skl-physio-ortho', 'Orthopedic Physiotherapy (DPT)', 1),
('skl-bls-acls', 'Basic / Advanced Cardiac Life Support', 1),
('skl-phlebotomy', 'Phlebotomy & Sample Extraction', 1),
('skl-geriatric-nursing', 'Geriatric & Bedside Nursing Care', 0);

CREATE TABLE `provider_skills` (
  `provider_id` varchar(255) NOT NULL,
  `skill_id` varchar(100) NOT NULL,
  `proficiency_level` enum('junior','experienced','specialist') NOT NULL DEFAULT 'experienced',
  `is_verified` tinyint(1) NOT NULL DEFAULT 0,
  `verified_at` datetime DEFAULT NULL,
  PRIMARY KEY (`provider_id`, `skill_id`),
  KEY `idx_ps_skill` (`skill_id`),
  CONSTRAINT `fk_ps_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ps_skill` FOREIGN KEY (`skill_id`) REFERENCES `clinical_skills` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `provider_skills` (`provider_id`, `skill_id`, `proficiency_level`, `is_verified`, `verified_at`) VALUES
('prov-mvph5ehz', 'skl-physio-ortho', 'specialist', 1, '2026-10-26 16:32:02'),
('prov-mvph5ehz', 'skl-iv-cannulation', 'experienced', 1, '2026-10-26 16:32:02'),
('prov-mvph5ehz', 'skl-bls-acls', 'experienced', 1, '2026-10-26 16:32:02');

CREATE TABLE `provider_badges` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `provider_id` varchar(255) NOT NULL,
  `badge_name` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_provider_badge` (`provider_id`, `badge_name`),
  CONSTRAINT `fk_provider_badges_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `provider_badges` (`provider_id`, `badge_name`) VALUES
('prov-mvph5ehz', 'Board Certified'),
('prov-mvph5ehz', 'Newly Registered'),
('prov-mvph5ehz', 'Ambulance coordination'),
('prov-mvph5ehz', 'Bed sore prevention care'),
('prov-mvph5ehz', 'Injection administration'),
('prov-mvph5ehz', 'IV drip setup / monitoring'),
('prov-mvph5ehz', 'Lab test booking'),
('prov-mvph5ehz', 'Medication reminders/assistance'),
('prov-mvph5ehz', 'Physiotherapy assistance');

CREATE TABLE `provider_schedules` (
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

CREATE TABLE `provider_documents` (
  `id` varchar(255) NOT NULL,
  `provider_id` varchar(255) DEFAULT NULL,
  `patient_id` varchar(255) DEFAULT NULL,
  `doc_type` varchar(100) NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `uploaded_at` datetime NOT NULL DEFAULT current_timestamp(),
  `status` varchar(50) NOT NULL DEFAULT 'pending_review',
  `rejection_reason` text DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_provider_docs_provider` (`provider_id`),
  KEY `idx_provider_docs_patient` (`patient_id`),
  CONSTRAINT `fk_provider_docs_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_provider_docs_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- 4. SERVICE CATALOG, UI GROUPS, CONSUMABLES, SOP TEMPLATES & PRICING RULES
-- ============================================================================

CREATE TABLE `service_categories` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `category_code` varchar(100) NOT NULL,
  `sub_category_name` varchar(100) NOT NULL,
  `consumer_group_title` varchar(150) DEFAULT NULL,
  `consumer_group_subtitle` varchar(255) DEFAULT NULL,
  `icon_slug` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_category_sub` (`category_code`, `sub_category_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `service_categories` (`id`, `category_code`, `sub_category_name`, `consumer_group_title`, `consumer_group_subtitle`, `icon_slug`) VALUES
(1, 'emergency_consult', 'Coordination & Triage', 'Emergency & Teleconsultation', 'Immediate ambulance dispatch, urgent ER doctors & specialist diet plans', 'ic_emergency_sos'),
(2, 'clinical_procedures', 'Home Clinical Procedures', 'Nurse Visits & Medical Procedures', 'Short home visits for injections, IV drips, dressings, tubes & breathing support', 'ic_clinical_proc'),
(3, 'daily_attendant', 'Bedside & Elder Care', 'Elder Care & Daily Attendant', 'Hourly, 12h/24h bedside watch, hygiene, mobility, feeding & newborn care', 'ic_daily_care'),
(4, 'recovery_physio', 'Rehab & Recovery', 'Post-Surgery Recovery & Rehab', 'Specialized care after hospital discharge, pain relief & home physiotherapy', 'ic_recovery_physio'),
(5, 'diagnostics_pharmacy', 'Diagnostics & Logistics', 'Lab Tests, Medicines & Hospital Help', 'Doorstep blood tests, medicine delivery, scan slots & hospital appointment booking', 'ic_diagnostics_addons');

CREATE TABLE `service_pricing` (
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

INSERT INTO `service_pricing` (`id`, `category_id`, `name`, `layman_title`, `layman_subtitle`, `price`, `base_amount_label`, `duration`, `service_type`, `description`, `search_synonyms`, `popular`, `requires_prescription`, `is_price_on_request`, `priority`, `created_at`) VALUES
-- 1. Emergency & Teleconsultation (emergency_consult)
('srv-ambulance-coordination', 1, 'Ambulance coordination', 'Book Emergency Ambulance', 'Fast dispatch of Oxygen/ICU ambulance with hospital ER alert', 99, 'per dispatch', 'Immediate', 'Home Visit', 'Immediate coordination, dispatch routing, and live triage sync with private ACLS/BLS ambulance lines.', 'ambulance, emergency hospital shift, 102, icu van', 0, 0, 0, 'High', '2026-10-09 18:00:41'),
('srv-doctor-escalation', 1, 'Immediate doctor escalation', 'Urgent Video Call with ER Doctor', 'Instant video call with a senior doctor if patient feels unwell', 499, 'per escalation', 'Immediate', 'Teleconsult', 'Instantly connect with a critical care physician or supervising doctor for clinical directives in complex situations.', 'emergency doctor, video call doctor, urgent advice', 1, 0, 0, 'Critical', '2026-10-09 18:00:41'),
('srv-dietician-consult', 1, 'Dietician', 'Custom Diet Chart Consultation', 'Video call with diet expert for diabetes, kidney, or recovery food', 299, 'per consult', 'Session', 'Teleconsult', 'Detailed clinical nutritional and therapeutic diet layout formulation by certified dietitian.', 'food chart, diet plan, sugar diet, weight', 0, 0, 0, 'Normal', '2026-10-09 18:00:41'),

-- 2. Nurse Visits & Medical Procedures (clinical_procedures)
('srv-injection-administration', 2, 'Injection administration', 'Injection at Home', 'Safe nurse visit to give prescribed IV, muscle, or skin injection', 99, 'per injection', 'One-time', 'Home Visit', 'Professional vaccine or prescribed injection delivery via Intravenous, Intramuscular, or Subcutaneous routes.', 'sui, tika, injection, vaccine, insulin shot', 1, 1, 0, 'High', '2026-10-09 18:00:41'),
('srv-iv-drip-setup', 2, 'IV drip setup / monitoring', 'Saline Bottle / IV Drip at Home', 'Put cannula in hand and run doctor-prescribed saline/medicine bottle', 199, 'per visit', 'One-time', 'Home Visit', 'Setup and clinical monitoring of intravenous saline, hydration fluids, or doctor-ordered intravenous lines.', 'saline bottle, glucose bottle, drip, cannula, weakness', 1, 1, 0, 'High', '2026-10-09 18:00:41'),
('srv-dressing-wound-care', 2, 'Dressing / wound care', 'Wound & Stitches Dressing', 'Clean and bandage surgery stitches, injury wounds, or diabetic sores', 199, 'per dressing', 'One-time', 'Home Visit', 'Advanced wound debridement, cleaning, and dressing of surgical, diabetic, or decubitus ulcers.', 'patti, tanke, stitches, wound cleaning, bandage', 1, 0, 0, 'High', '2026-10-09 18:00:41'),
('srv-catheter-care-proc', 2, 'Catheter insertion / care', 'Urine Pipe (Catheter) Care', 'Fix blocked urine bag, change pipe, or new insertion at home', 199, 'per visit', 'One-time', 'Home Visit', 'Sterile Foley urinary catheter insertion, removal, bag flushing, or ostomy care by a qualified clinician.', 'urine pipe, susu pipe, foley, urine bag blocked, catheter', 0, 1, 0, 'High', '2026-10-09 18:00:41'),
('srv-ryles-tube-feeding', 2, 'Ryle’s tube feeding support', 'Nose Feeding Pipe (Ryle\'\'s Tube)', 'Liquid food feeding, blocked nose pipe check, or tube change', 199, 'per visit', 'One-time', 'Home Visit', 'Care, positioning, safety checks, and enteral nutritional feed delivery through a nasogastric tube (Ryle’s tube).', 'nose pipe, food pipe, ryles tube, liquid feed', 0, 1, 0, 'Critical', '2026-10-09 18:00:41'),
('srv-nebulization', 2, 'Nebulization', 'Steam / Nebulizer for Breathing', 'Nebulizer mask session for cough, asthma, wheezing, or congestion', 199, 'per session', 'One-time', 'Home Visit', 'Safe in-home nebulizer administration for respiratory conditions like asthma, COPD, or bronchitis.', 'steam machine, asthma pump, breathing problem, cough', 0, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-oxygen-admin', 2, 'Oxygen administration', 'Oxygen Machine Setup at Home', 'Set up oxygen cylinder/concentrator and check oxygen mask flow', 0, 'Prescription Required', 'One-time', 'Home Visit', 'Oxygen therapy setup support, concentrator setup, flow meter calibration, and continuous SpO2 oversight.', 'oxygen cylinder, concentrator, low spo2, breathing', 0, 1, 1, 'Critical', '2026-10-09 18:00:41'),
('srv-suctioning', 2, 'Suctioning', 'Throat Mucus & Airway Clearing', 'Machine suction to clear phlegm/mucus from throat or neck tube', 499, 'per session', 'One-time', 'Home Visit', 'Airway clearing suctioning or tracheostomy care to maintain clear respiratory ventilation.', 'balgam machine, throat block, tracheostomy, phlegm', 0, 1, 0, 'Critical', '2026-10-09 18:00:41'),

-- 3. Elder Care & Daily Attendant (daily_attendant)
('srv-bedside-observation', 3, 'Bedside patient observation', '12hr / 24hr Dedicated Nurse Watch', 'Nurse sits beside patient continuously to watch vitals & comfort', 99, 'per hour', '12h/24h', 'Home Visit', 'Continuous bedside monitoring and patient watch for post-surgery or critical observation.', 'night nurse, full day attendant, ICU watch at home, bedside sitting', 0, 0, 0, 'High', '2026-10-09 18:00:41'),
('srv-bedsore-prevention', 3, 'Bed sore prevention care', 'Bed Sore Care (For Bedridden)', 'Back cleaning, air-bed check, and turning patient every 2 hours', 199, 'per hour', '12h/24h', 'Home Visit', 'Bedridden patient rotation, hygiene, skin checks, and position changes to avert pressure sore buildup.', 'back wound, bed sore, turning patient, skin rash', 0, 0, 0, 'High', '2026-10-09 18:00:41'),
('srv-personal-hygiene', 3, 'Personal hygiene support', 'Sponge Bath, Grooming & Diaper Care', 'Dignified sponge bath on bed, hair wash, clothes & diaper change', 199, 'per hour', 'All', 'Home Visit', 'Caring grooming, bathing, hair-washing, and personal hygiene aid to maintain dignity and freshness.', 'sponge bath, diaper change, cleaning, brushing, hygiene', 1, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-feeding-assistance', 3, 'Feeding assistance', 'Meal Feeding Helper', 'Patient and gentle help feeding meals without choking risk', 199, 'per hour', 'All', 'Home Visit', 'In-home dietary support and assistance with feeding, tailored to individual safety/aspiration needs.', 'khana khilana, spoon feeding, meal help', 0, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-mobility-assistance', 3, 'Mobility assistance', 'Walking & Bed-to-Chair Help', 'Safe support to help weak or elderly patients walk or sit up', 199, 'per hour', 'All', 'Home Visit', 'Movement support and guided transitions to prevent falls and encourage physical progress.', 'walking help, wheelchair transfer, fall support', 0, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-medication-reminders', 3, 'Medication reminders/assistance', 'Timely Medicine Helper', 'Help sorting and giving daily pills on time with water', 199, 'per hour', 'All', 'Home Visit', 'Scheduled reminders and assist with daily prescribed pills/medication regimens.', 'medicine helper, pill box, dawai time', 1, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-elderly-monitoring', 3, 'Daily health monitoring', 'Senior Citizen Daily Check-in', 'Routine daily checkups for seniors including sugar, BP & medicine check', 50, 'per day (Weekly)', 'All', 'Home Visit', 'Routine daily checkups for seniors including vitals logs, cognitive check, and medication audit.', 'parents checkup, senior care, daily nurse visit', 1, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-vital-signs', 3, 'Vital signs monitoring', 'BP, Sugar & Oxygen Checkup', 'Quick nurse visit to check Blood Pressure, Sugar, Pulse & SpO2', 99, 'per visit', 'All', 'Home Visit', 'Routine patient vitals check, oxygen levels, and blood pressure checks by a health professional.', 'bp check, sugar test, fever check, oximeter, vitals', 1, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-newborn-care', 3, 'New born nursing care', 'Newborn Baby & Mother Care', 'Baby bath, cord cleaning, massage, and breastfeeding support', 199, 'per hour', 'All', 'Home Visit', 'Experienced newborn bathing, cord sanitization, breastfeeding coaching, and developmental milestone tracking.', 'baby bath, japa, newborn nurse, mother care', 0, 0, 0, 'Normal', '2026-10-09 18:00:41'),

-- 4. Post-Surgery Recovery & Rehab (recovery_physio)
('srv-postsurgery-rehab', 4, 'Post-surgery Rehab', 'After-Surgery Home Recovery', 'Complete care after hospital discharge (drains, vitals, stitches)', 299, 'per visit', '12h/24h', 'Home Visit', 'Bedside post-surgical monitoring, vital logs tracking, recovery exercises assist, and status checks.', 'hospital discharge, operation recovery, post surgery', 1, 1, 0, 'Critical', '2026-10-09 18:00:41'),
('srv-physiotherapy-assistance', 4, 'Physiotherapy assistance', 'Physiotherapy at Home', 'Exercise session for back pain, knee replacement, or paralysis', 499, 'per session', 'Session', 'Home Visit', 'Guided rehabilitation exercises, muscle stretch aid, gait training, and mobility workouts.', 'physio, exercise, back pain, paralysis, stroke', 1, 0, 0, 'High', '2026-10-09 18:00:41'),
('srv-pain-management', 4, 'Pain management assistance', 'Pain Relief & Comfort Care', 'Hot/cold therapy, posture adjustment, and prescribed pain relief', 299, 'per visit', 'All', 'Home Visit', 'Help coordinate and administer doctor-ordered pain mitigation schedules and logging of pain levels.', 'body pain, joint pain, cancer pain, comfort', 0, 1, 0, 'High', '2026-10-09 18:00:41'),

-- 5. Lab Tests, Medicines & Hospital Help (diagnostics_pharmacy)
('srv-sample-collection', 5, 'Sample collection', 'Blood & Urine Test at Home', 'Lab technician collects blood or urine sample from home', 49, 'per collection', 'One-time', 'Home Visit', 'Phlebotomy blood-draw, urine sample pickup, or nasal swab extraction at home under temperature-controlled guidelines.', 'blood test, lab sample, urine test, fever panel', 1, 0, 0, 'Normal', '2026-10-09 18:00:41'),
('srv-medicine-pickup', 5, 'Medicine pickup/Medical Equipment', 'Medicine & Equipment Delivery', 'Pick up prescribed medicines or rent medical items from pharmacy', 49, 'per order', 'Optional', 'Home Visit', 'Dropoff of clinical prescription at nearby pharmacy, and secure transport of medicine or oxygen accessories back to your doorstep.', 'dawai delivery, pharmacy pickup, medical store', 0, 0, 0, 'Low', '2026-10-09 18:00:41'),
('srv-lab-test-booking', 5, 'Lab test booking', 'Book Lab / Scan Slot (X-Ray/MRI)', 'Priority booking at partner NABL diagnostic centers with discount', 49, 'per booking', 'Optional', 'Home Visit', 'Direct slots reservation and registration at partner diagnostic centers or NABL accredited labs with expedited queues.', 'xray booking, mri slot, ultrasound, diagnostic lab', 0, 0, 0, 'Low', '2026-10-09 18:00:41'),
('srv-hospital-followup', 5, 'Hospital follow-up coordination', 'Hospital Doctor Appointment Help', 'Organize discharge papers and book follow-up visit with surgeon', 199, 'per coordination', 'Optional', 'Home Visit', 'Post-discharge administrative support, coordination with consulting specialist hospital clinic, and booking follow-up slots.', 'discharge summary, hospital appointment, file work', 0, 0, 0, 'Normal', '2026-10-09 18:00:41');

CREATE TABLE `service_includes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `service_id` varchar(255) NOT NULL,
  `included_item` varchar(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_service_includes_service` (`service_id`),
  CONSTRAINT `fk_service_includes_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `service_includes` (`service_id`, `included_item`) VALUES
('srv-ambulance-coordination', 'Emergency triage logs and hotline sync'),
('srv-ambulance-coordination', 'Real-time paramedic ambulance routing'),
('srv-ambulance-coordination', 'Emergency room handover notice'),
('srv-ambulance-coordination', 'ER arrival booking'),
('srv-bedside-observation', 'Continuous bedside patient sitting'),
('srv-bedside-observation', 'Regular status log checks'),
('srv-bedside-observation', 'Position adjustments'),
('srv-bedside-observation', 'Emergency alert triggering'),
('srv-bedsore-prevention', 'Patient 2-hourly rotation scheduling'),
('srv-bedsore-prevention', 'Moisture check & barrier application'),
('srv-bedsore-prevention', 'Air-bed configuration assist'),
('srv-bedsore-prevention', 'Skin redness logs'),
('srv-catheter-care-proc', 'Sterile Foley catheter insertion'),
('srv-catheter-care-proc', 'Urine drainage bag flush'),
('srv-catheter-care-proc', 'Aseptic hygiene wash'),
('srv-catheter-care-proc', 'Catheter patency check'),
('srv-dietician-consult', 'Chronic condition diabetic diet plan'),
('srv-dietician-consult', 'Kidney renal diet assessment'),
('srv-dietician-consult', 'Hydration/electrolyte chart'),
('srv-dietician-consult', 'Menu composition planning list'),
('srv-doctor-escalation', 'Supervising ER physician conference line'),
('srv-doctor-escalation', 'Active vitals dashboard telemetry streaming'),
('srv-doctor-escalation', 'Critical treatment guidelines advisory'),
('srv-doctor-escalation', 'E-prescription handover'),
('srv-dressing-wound-care', 'Sterile wound debridement cleaning'),
('srv-dressing-wound-care', 'Betadine/antiseptic shield pack'),
('srv-dressing-wound-care', 'Infection sign monitoring chart'),
('srv-dressing-wound-care', 'Surgical site inspection'),
('srv-elderly-monitoring', 'Elderly cognitive engagement'),
('srv-elderly-monitoring', 'Routine blood glucose monitoring'),
('srv-elderly-monitoring', 'Medication catalog logs'),
('srv-elderly-monitoring', 'Activity check'),
('srv-feeding-assistance', 'Aspirate prevention guidance'),
('srv-feeding-assistance', 'Meal size division support'),
('srv-feeding-assistance', 'Post-meal oral hygiene assist'),
('srv-feeding-assistance', 'Patient posture monitoring'),
('srv-hospital-followup', 'Discharge summary logging and assessment'),
('srv-hospital-followup', 'Specialist appointment scheduling'),
('srv-hospital-followup', 'Care plan updates transfer'),
('srv-hospital-followup', 'Medical records compilation helper'),
('srv-injection-administration', 'Aseptic site cleaning'),
('srv-injection-administration', 'Safe syringe discard protocol'),
('srv-injection-administration', '15-min reaction monitoring'),
('srv-injection-administration', 'Vitals check'),
('srv-iv-drip-setup', 'Cannulation setup'),
('srv-iv-drip-setup', 'Drip rate speed calibration'),
('srv-iv-drip-setup', 'Saline/fluid line monitoring'),
('srv-iv-drip-setup', 'Phlebitis sign checks'),
('srv-lab-test-booking', 'NABL accredited clinical lab slots reservation'),
('srv-lab-test-booking', 'Discounted corporate rates matching'),
('srv-lab-test-booking', 'E-report cloud sync'),
('srv-lab-test-booking', 'Lab order verification'),
('srv-medication-reminders', 'Pill sorting check'),
('srv-medication-reminders', 'Timely reminder alert'),
('srv-medication-reminders', 'Water assist and intake log'),
('srv-medication-reminders', 'Refill warning alerts'),
('srv-medicine-pickup', 'Pharmacy prescription dropoff'),
('srv-medicine-pickup', 'Sealed pharmaceutical collection'),
('srv-medicine-pickup', 'Doorstep verification matching'),
('srv-medicine-pickup', 'Cold-chain handling where needed'),
('srv-mobility-assistance', 'Walking aid support'),
('srv-mobility-assistance', 'Safe transfer techniques'),
('srv-mobility-assistance', 'Light stretching exercise helper'),
('srv-mobility-assistance', 'Fall risk inspection'),
('srv-nebulization', 'Nebulizer machine sanitization'),
('srv-nebulization', 'Bronchodilator medication admin support'),
('srv-nebulization', 'Post-nebulization breathing logs'),
('srv-nebulization', 'Pulse oximetry check'),
('srv-newborn-care', 'Baby bathing and hygiene'),
('srv-newborn-care', 'Umbilical cord cleaning'),
('srv-newborn-care', 'Mother latching assistance'),
('srv-newborn-care', 'Newborn sleeping safety audit'),
('srv-oxygen-admin', 'Oxygen concentrator setup support'),
('srv-oxygen-admin', 'Flow meter calibration (L/min)'),
('srv-oxygen-admin', 'SpO2 validation logs'),
('srv-oxygen-admin', 'Nasal cannula fitting check'),
('srv-pain-management', 'Analgesic scheduling checks'),
('srv-pain-management', 'Pain scale logs creation'),
('srv-pain-management', 'Cold/warm therapy guidance'),
('srv-pain-management', 'Patient comfort repositioning'),
('srv-personal-hygiene', 'Bed sponge bath assist'),
('srv-personal-hygiene', 'Oral hygiene and grooming'),
('srv-personal-hygiene', 'Clothing change help'),
('srv-personal-hygiene', 'Incontinence management helper'),
('srv-physiotherapy-assistance', 'Therapeutic exercise helper'),
('srv-physiotherapy-assistance', 'Gait and posture balance trainer'),
('srv-physiotherapy-assistance', 'Assisted range of motion tests'),
('srv-physiotherapy-assistance', 'Home workout chart'),
('srv-postsurgery-rehab', 'Bedside recovery status assessments'),
('srv-postsurgery-rehab', 'Surgical drain management'),
('srv-postsurgery-rehab', 'Post-discharge checklist adherence'),
('srv-postsurgery-rehab', 'Wound infection check'),
('srv-ryles-tube-feeding', 'Aspiration check protocol'),
('srv-ryles-tube-feeding', 'Semi-solid nutritional feed prep'),
('srv-ryles-tube-feeding', 'Tube flush assessment'),
('srv-ryles-tube-feeding', 'Placement verification test'),
('srv-sample-collection', 'Hygienic blood draw / swab extraction'),
('srv-sample-collection', 'Temperature-controlled sample transit container'),
('srv-sample-collection', 'Lab report delivery dispatch'),
('srv-sample-collection', 'Full vacuum tube sterile kits'),
('srv-suctioning', 'Airway tracheostomy cleaning'),
('srv-suctioning', 'Oral suction catheter flushing'),
('srv-suctioning', 'Pulse oximetry pre/post check'),
('srv-suctioning', 'Sterile catheter kit'),
('srv-vital-signs', 'Blood Pressure monitoring'),
('srv-vital-signs', 'Pulse & Oxygen saturation check'),
('srv-vital-signs', 'Temperature recording'),
('srv-vital-signs', 'Vitals trend logbook');

CREATE TABLE `service_required_skills` (
  `service_id` varchar(255) NOT NULL,
  `skill_id` varchar(100) NOT NULL,
  `minimum_proficiency` enum('junior','experienced','specialist') NOT NULL DEFAULT 'junior',
  PRIMARY KEY (`service_id`, `skill_id`),
  KEY `idx_srs_skill` (`skill_id`),
  CONSTRAINT `fk_srs_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_srs_skill` FOREIGN KEY (`skill_id`) REFERENCES `clinical_skills` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `service_required_skills` (`service_id`, `skill_id`, `minimum_proficiency`) VALUES
('srv-iv-drip-setup', 'skl-iv-cannulation', 'experienced'),
('srv-dressing-wound-care', 'skl-wound-debridement', 'experienced'),
('srv-catheter-care-proc', 'skl-catheterization', 'experienced'),
('srv-ryles-tube-feeding', 'skl-ryles-tube', 'experienced'),
('srv-suctioning', 'skl-tracheostomy', 'specialist'),
('srv-physiotherapy-assistance', 'skl-physio-ortho', 'experienced'),
('srv-sample-collection', 'skl-phlebotomy', 'junior');

CREATE TABLE `consumable_catalog` (
  `id` varchar(100) NOT NULL,
  `item_name` varchar(255) NOT NULL,
  `sku_code` varchar(100) NOT NULL,
  `item_type` enum('single_use_sterile','medication','rental_equipment') NOT NULL DEFAULT 'single_use_sterile',
  `unit_cost_inr` int(11) NOT NULL DEFAULT 0,
  `billable_price_inr` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_consumable_sku` (`sku_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `consumable_catalog` (`id`, `item_name`, `sku_code`, `item_type`, `unit_cost_inr`, `billable_price_inr`) VALUES
('con-foley-16fr', 'Sterile Foley Catheter 16Fr + Urobag', 'MED-CAT-16', 'single_use_sterile', 180, 299),
('con-iv-cannula-20g', 'IV Cannula 20G + Infusate Set + Tegaderm', 'MED-IVC-20', 'single_use_sterile', 65, 120),
('con-wound-kit-l', 'Large Sterile Debridement & Betadine Dressing Pack', 'MED-WND-LG', 'single_use_sterile', 90, 150),
('con-o2-5lpm', '5LPM Portable Oxygen Concentrator (Rental/Day)', 'EQP-OXY-5L', 'rental_equipment', 0, 650);

CREATE TABLE `service_required_consumables` (
  `service_id` varchar(255) NOT NULL,
  `consumable_id` varchar(100) NOT NULL,
  `qty_required` int(11) NOT NULL DEFAULT 1,
  `is_included_in_base_price` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`service_id`, `consumable_id`),
  CONSTRAINT `fk_src_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_src_consumable` FOREIGN KEY (`consumable_id`) REFERENCES `consumable_catalog` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `provider_kit_inventory` (
  `provider_id` varchar(255) NOT NULL,
  `consumable_id` varchar(100) NOT NULL,
  `quantity_in_hand` int(11) NOT NULL DEFAULT 0,
  `batch_number` varchar(100) DEFAULT NULL,
  `expiry_date` date DEFAULT NULL,
  `last_restocked_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`provider_id`, `consumable_id`),
  CONSTRAINT `fk_pki_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pki_consumable` FOREIGN KEY (`consumable_id`) REFERENCES `consumable_catalog` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `service_checklist_templates` (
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

INSERT INTO `service_checklist_templates` (`service_id`, `step_order`, `step_title`, `requires_photo_proof`, `requires_vitals_entry`, `is_mandatory`) VALUES
('srv-injection-administration', 1, 'Verify doctor prescription & medication expiry', 1, 0, 1),
('srv-injection-administration', 2, 'Record baseline pre-procedure vitals', 0, 1, 1),
('srv-injection-administration', 3, 'Aseptic site preparation & injection delivery', 0, 0, 1),
('srv-injection-administration', 4, '15-minute post-injection adverse reaction watch', 0, 1, 1);

CREATE TABLE `pricing_rules` (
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

INSERT INTO `pricing_rules` (`id`, `rule_name`, `rule_type`, `calculation_mode`, `amount_value`, `applicable_start_time`, `applicable_end_time`, `is_active`) VALUES
('rule-std-platform', 'Standard Platform Fee', 'platform_fee', 'flat', 30.00, NULL, NULL, 1),
('rule-night-surge', 'Late Night Clinical Dispatch Surcharge', 'night_surge', 'flat', 150.00, '22:00:00', '06:00:00', 1),
('rule-immediate-slot', 'Immediate (15-30 Mins) Express Dispatch Fee', 'emergency_Immediate_fee', 'flat', 99.00, NULL, NULL, 1);

CREATE TABLE `booking_time_slots` (
  `id` varchar(100) NOT NULL,
  `slot_label` varchar(100) NOT NULL,
  `slot_type` enum('immediate','scheduled') NOT NULL DEFAULT 'scheduled',
  `start_hour` time DEFAULT NULL,
  `end_hour` time DEFAULT NULL,
  `surcharge_rule_id` varchar(100) DEFAULT NULL,
  `sort_order` int(11) NOT NULL DEFAULT 1,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_bts_rule` FOREIGN KEY (`surcharge_rule_id`) REFERENCES `pricing_rules` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `booking_time_slots` (`id`, `slot_label`, `slot_type`, `start_hour`, `end_hour`, `surcharge_rule_id`, `sort_order`, `is_active`) VALUES
('slot-immediate', 'Immediate (15-30 Mins)', 'immediate', NULL, NULL, 'rule-immediate-slot', 1, 1),
('slot-morning', 'Morning (08:00 AM - 12:00 PM)', 'scheduled', '08:00:00', '12:00:00', NULL, 2, 1),
('slot-afternoon', 'Afternoon (12:00 PM - 04:00 PM)', 'scheduled', '12:00:00', '16:00:00', NULL, 3, 1),
('slot-evening', 'Evening (04:00 PM - 08:00 PM)', 'scheduled', '16:00:00', '20:00:00', NULL, 4, 1),
('slot-night', 'Night Care (08:00 PM - 11:00 PM)', 'scheduled', '20:00:00', '23:00:00', 'rule-night-surge', 5, 1);

-- ============================================================================
-- 5. CARE DURATION PLANS & ALLOWED DURATIONS MATRIX
-- ============================================================================

CREATE TABLE `care_duration_plans` (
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

INSERT INTO `care_duration_plans` 
(`id`, `duration_name`, `layman_label`, `use_case_badge`, `pricing_mode`, `surcharge_inr`, `discount_pct`, `billing_days_multiplier`, `sort_order`) VALUES
('dur-onetime', 'One-time visit', 'Single Visit (1 Task / Session)', 'Single task', 'base_price', 0.00, 0.00, 1, 1),
('dur-12h-shift', '12-hour shift', '12-Hour Day or Night Nurse Shift', 'Extended care', 'flat_surcharge', 1999.00, 0.00, 1, 2),
('dur-24h-shift', '24-hour attendant', '24-Hour Live-In Caregiver / Nurse', 'Continuous care', 'flat_surcharge', 3999.00, 0.00, 1, 3),
('dur-weekly', 'Weekly care plan', '7-Day Recovery Plan (Save 7%)', 'Short recovery', 'percentage_discount', 0.00, 7.00, 7, 4),
('dur-monthly', 'Monthly care package', '30-Day Complete Care Plan (Save 15%)', 'Long-term care', 'percentage_discount', 0.00, 15.00, 30, 5);

CREATE TABLE `service_allowed_durations` (
  `service_id` varchar(255) NOT NULL,
  `duration_plan_id` varchar(50) NOT NULL,
  `is_default_selection` tinyint(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`service_id`, `duration_plan_id`),
  CONSTRAINT `fk_sad_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sad_duration` FOREIGN KEY (`duration_plan_id`) REFERENCES `care_duration_plans` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `service_allowed_durations` (`service_id`, `duration_plan_id`, `is_default_selection`)
SELECT `id`, 'dur-onetime', 1
FROM `service_pricing`
WHERE `duration` IN ('One-time', 'Session', 'Immediate', 'Optional');

INSERT INTO `service_allowed_durations` (`service_id`, `duration_plan_id`, `is_default_selection`)
SELECT `id`, 'dur-12h-shift', 1 FROM `service_pricing` WHERE `duration` = '12h/24h'
UNION ALL
SELECT `id`, 'dur-24h-shift', 0 FROM `service_pricing` WHERE `duration` = '12h/24h'
UNION ALL
SELECT `id`, 'dur-weekly', 0 FROM `service_pricing` WHERE `duration` = '12h/24h'
UNION ALL
SELECT `id`, 'dur-monthly', 0 FROM `service_pricing` WHERE `duration` = '12h/24h';

INSERT INTO `service_allowed_durations` (`service_id`, `duration_plan_id`, `is_default_selection`)
SELECT s.id, d.id, CASE WHEN d.id = 'dur-onetime' THEN 1 ELSE 0 END
FROM `service_pricing` s
CROSS JOIN `care_duration_plans` d
WHERE s.duration = 'All';

INSERT INTO `service_allowed_durations` (`service_id`, `duration_plan_id`, `is_default_selection`) VALUES
('srv-physiotherapy-assistance', 'dur-weekly', 0),
('srv-physiotherapy-assistance', 'dur-monthly', 0);

-- ============================================================================
-- 6. CART, BOOKINGS, DISPATCH, STATE MACHINE & CONSENTS
-- ============================================================================

CREATE TABLE `cart_items` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `service_id` varchar(255) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_cart_user_service` (`user_id`, `service_id`),
  KEY `idx_cart_service` (`service_id`),
  CONSTRAINT `fk_cart_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE,
  CONSTRAINT `fk_cart_service` FOREIGN KEY (`service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `bookings` (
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
  `payment_status` varchar(50) NOT NULL DEFAULT 'paid',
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
  PRIMARY KEY (`id`),
  KEY `idx_bookings_patient` (`patient_id`),
  KEY `idx_bookings_provider` (`provider_id`),
  KEY `idx_bookings_address` (`address_id`),
  CONSTRAINT `fk_bookings_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bookings_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_bookings_address` FOREIGN KEY (`address_id`) REFERENCES `user_addresses` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `bookings` (`id`, `patient_id`, `provider_id`, `address_id`, `scheduled_date`, `time_slot`, `status`, `platform_fee`, `discount`, `payment_method`, `payment_status`, `medical_notes`, `intake_intent`, `care_duration`, `start_service_otp`, `service_started_at`, `is_completed_by_provider`, `completed_by_provider_at`, `is_completed_by_patient`, `completed_by_patient_at`, `current_eta_minutes`, `created_at`) VALUES
('CX-2026-5819', 'pat-usr-1793031809995-fb3ed', 'prov-mvph5ehz', 'addr-usr-1793031809995', '2026-10-29', 'Immediate (15-30 Mins)', 'cancelled', 30, 0, 'upi', 'pending', 'Ambulance coordination (x1)', NULL, NULL, '6740', NULL, 0, NULL, 0, NULL, 18, '2026-10-29 19:27:55'),
('CX-2026-8801', 'pat-usr-1793031809995-fb3ed', NULL, 'addr-usr-1793031809995', '2026-10-29', 'Immediate (15-30 Mins)', 'cancelled', 30, 0, 'upi', 'pending', 'Ambulance coordination (x1)', NULL, NULL, '5346', NULL, 0, NULL, 0, NULL, 18, '2026-10-29 19:08:41');

CREATE TABLE `booking_items` (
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

INSERT INTO `booking_items` (`booking_id`, `service_id`, `item_type`, `quantity`, `unit_price`, `status`) VALUES
('CX-2026-5819', 'srv-ambulance-coordination', 'primary', 1, 99, 'Pending'),
('CX-2026-8801', 'srv-ambulance-coordination', 'primary', 1, 99, 'Pending');

CREATE TABLE `booking_checklist_items` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `booking_id` varchar(255) NOT NULL,
  `step_name` varchar(255) NOT NULL,
  `is_completed` tinyint(1) NOT NULL DEFAULT 0,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_checklist_booking` (`booking_id`),
  CONSTRAINT `fk_checklist_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `provider_live_locations` (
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
  KEY `idx_pll_status_coords` (`duty_status`, `latitude`, `longitude`),
  CONSTRAINT `fk_pll_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pll_booking` FOREIGN KEY (`active_booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `dispatch_logs` (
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

CREATE TABLE `booking_status_history` (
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
  CONSTRAINT `fk_bsh_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_bsh_user` FOREIGN KEY (`changed_by_user_id`) REFERENCES `users` (`uid`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `booking_otp_logs` (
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
  KEY `idx_otp_booking_purpose` (`booking_id`, `otp_purpose`),
  CONSTRAINT `fk_otp_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `patient_consents` (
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
  CONSTRAINT `fk_consent_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_consent_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- 7. CLINICAL VITALS, TELECONSULT, LABS & EMERGENCY DISPATCH
-- ============================================================================

CREATE TABLE `patient_vitals_history` (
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
  CONSTRAINT `fk_vitals_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vitals_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `vital_reference_ranges` (
  `vital_code` varchar(50) NOT NULL,
  `display_name` varchar(100) NOT NULL,
  `unit` varchar(30) NOT NULL,
  `min_normal` decimal(6,2) NOT NULL,
  `max_normal` decimal(6,2) NOT NULL,
  `critical_low` decimal(6,2) NOT NULL,
  `critical_high` decimal(6,2) NOT NULL,
  `auto_suggest_service_id` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`vital_code`),
  CONSTRAINT `fk_vrr_service` FOREIGN KEY (`auto_suggest_service_id`) REFERENCES `service_pricing` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `vital_reference_ranges` (`vital_code`, `display_name`, `unit`, `min_normal`, `max_normal`, `critical_low`, `critical_high`, `auto_suggest_service_id`) VALUES
('bp_sys', 'Systolic BP', 'mmHg', 90.00, 120.00, 70.00, 180.00, 'srv-doctor-escalation'),
('bp_dia', 'Diastolic BP', 'mmHg', 60.00, 80.00, 45.00, 120.00, 'srv-doctor-escalation'),
('heart_rate', 'Heart Rate', 'bpm', 60.00, 100.00, 45.00, 140.00, 'srv-doctor-escalation'),
('spo2', 'Oxygen Saturation (SpO2)', '%', 95.00, 100.00, 88.00, 100.00, 'srv-oxygen-admin'),
('temp_c', 'Body Temperature', '°C', 36.10, 37.20, 35.00, 39.50, 'srv-doctor-escalation'),
('glucose_random', 'Blood Glucose', 'mg/dL', 70.00, 140.00, 54.00, 300.00, 'srv-doctor-escalation');

CREATE TABLE `prescriptions` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) DEFAULT NULL,
  `patient_id` varchar(255) NOT NULL,
  `provider_id` varchar(255) DEFAULT NULL,
  `medication_name` varchar(255) NOT NULL,
  `dosage` varchar(100) NOT NULL,
  `frequency` varchar(100) NOT NULL,
  `instructions` text DEFAULT NULL,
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

CREATE TABLE `teleconsult_sessions` (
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
  CONSTRAINT `fk_tele_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tele_field_prov` FOREIGN KEY (`escalated_by_provider_id`) REFERENCES `providers` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_tele_doctor` FOREIGN KEY (`supervising_doctor_id`) REFERENCES `providers` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `partner_hospitals` (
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

INSERT INTO `partner_hospitals` (`id`, `hospital_name`, `er_hotline_phone`, `address`, `latitude`, `longitude`, `has_icu_beds_available`, `has_cath_lab`) VALUES
('hosp-medanta-ggn', 'Medanta - The Medicity', '+91-124-4141414', 'CH Baktawar Singh Rd, Sector 38, Gurugram', 28.4395000, 77.0408000, 1, 1),
('hosp-fortis-ggn', 'Fortis Memorial Research Institute', '+91-124-4962200', 'Sector 44, Opposite HUDA City Centre, Gurugram', 28.4590000, 77.0725000, 1, 1);

CREATE TABLE `ambulance_dispatches` (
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
  CONSTRAINT `fk_amb_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_amb_hospital` FOREIGN KEY (`destination_hospital_id`) REFERENCES `partner_hospitals` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `partner_labs` (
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

INSERT INTO `partner_labs` (`id`, `lab_name`, `nabl_accreditation_no`, `contact_phone`, `address`, `latitude`, `longitude`, `is_active`) VALUES
('lab-lalpath-ggn', 'Dr. Lal PathLabs Regional Reference Lab', 'NABL-MC-2104', '+91-124-3988505', 'Sector 18, Udyog Vihar, Gurugram', 28.4962000, 77.0815000, 1);

CREATE TABLE `lab_samples` (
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
  CONSTRAINT `fk_samples_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_samples_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_samples_provider` FOREIGN KEY (`collected_by_provider_id`) REFERENCES `providers` (`id`),
  CONSTRAINT `fk_samples_lab` FOREIGN KEY (`partner_lab_id`) REFERENCES `partner_labs` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `lab_reports` (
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
  CONSTRAINT `fk_reports_sample` FOREIGN KEY (`sample_id`) REFERENCES `lab_samples` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_reports_patient` FOREIGN KEY (`patient_id`) REFERENCES `patients` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- 8. MESSAGING, NOTIFICATIONS, REVIEWS & FINANCIAL LEDGERS
-- ============================================================================

CREATE TABLE `care_messages` (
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
  CONSTRAINT `fk_messages_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE,
  CONSTRAINT `fk_messages_receiver` FOREIGN KEY (`receiver_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `notifications` (
  `id` varchar(255) NOT NULL,
  `user_id` varchar(255) NOT NULL,
  `title` varchar(255) NOT NULL,
  `body` text NOT NULL,
  `type` varchar(50) NOT NULL DEFAULT 'general',
  `is_read` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user` (`user_id`),
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `notifications` (`id`, `user_id`, `title`, `body`, `type`, `is_read`, `created_at`) VALUES
('notif-1793270870826-r46e', 'usr-1793031809995-fb3ed', 'Booking Confirmed', 'Care appointment #CX-2026-1183 confirmed for 2026-10-29 (Immediate (15-30 Mins)). Dispatch team notified!', 'booking_status', 0, '2026-10-29 10:47:50'),
('notif-1793300923074-8aee', 'usr-1793031809995-fb3ed', 'Booking Confirmed', 'Care appointment #CX-2026-8801 confirmed for 2026-10-29 (Immediate (15-30 Mins)). Dispatch team notified!', 'booking_status', 0, '2026-10-29 19:08:43'),
('notif-1793302077561-rian', 'usr-1793031809995-fb3ed', 'Booking Confirmed', 'Care appointment #CX-2026-5819 confirmed for 2026-10-29 (Immediate (15-30 Mins)). Dispatch team notified!', 'booking_status', 0, '2026-10-29 19:27:57');

CREATE TABLE `reviews` (
  `id` varchar(255) NOT NULL,
  `booking_id` varchar(255) NOT NULL,
  `rating` int(11) NOT NULL,
  `comment` text DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reviews_booking` (`booking_id`),
  CONSTRAINT `fk_reviews_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `payouts` (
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

CREATE TABLE `payment_transactions` (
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
  CONSTRAINT `fk_pt_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pt_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `provider_earning_ledger` (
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
  UNIQUE KEY `uk_ledger_booking_prov` (`booking_id`, `provider_id`),
  KEY `idx_ledger_provider_status` (`provider_id`, `settlement_status`),
  CONSTRAINT `fk_ledger_provider` FOREIGN KEY (`provider_id`) REFERENCES `providers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ledger_booking` FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ledger_payout` FOREIGN KEY (`payout_id`) REFERENCES `payouts` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- 9. DYNAMIC SYMPTOM TRIAGE & NOTIFICATION TEMPLATES
-- ============================================================================

CREATE TABLE `symptom_triage_map` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `symptom_keyword` varchar(255) NOT NULL,
  `patient_prompt_question` varchar(255) NOT NULL,
  `recommended_service_id` varchar(255) NOT NULL,
  `urgency_level` enum('routine','urgent','critical_er') NOT NULL DEFAULT 'routine',
  `sort_order` int(11) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_stm_service` FOREIGN KEY (`recommended_service_id`) REFERENCES `service_pricing` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `symptom_triage_map` (`symptom_keyword`, `patient_prompt_question`, `recommended_service_id`, `urgency_level`, `sort_order`) VALUES
('Blocked Urine / Catheter Pain', 'Is the urine bag dry for >4 hours or leaking around the tube?', 'srv-catheter-care-proc', 'urgent', 1),
('Post-Surgery Wound Redness', 'Is there fresh discharge, pus, or fever around the surgical stitches?', 'srv-dressing-wound-care', 'urgent', 2),
('Breathing Difficulty / Low SpO2', 'Is pulse oximeter reading below 92% or severe wheezing present?', 'srv-nebulization', 'critical_er', 3),
('Severe Dehydration / Weakness', 'Did a physician prescribe IV fluids or saline drip at home?', 'srv-iv-drip-setup', 'routine', 4);

CREATE TABLE `notification_templates` (
  `template_key` varchar(100) NOT NULL,
  `channel` enum('in_app','push_fcm','sms','whatsapp') NOT NULL DEFAULT 'in_app',
  `title_template` varchar(255) NOT NULL,
  `body_template` text NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`template_key`, `channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `notification_templates` (`template_key`, `channel`, `title_template`, `body_template`, `is_active`) VALUES
('BOOKING_CONFIRMED', 'in_app', 'Booking Confirmed', 'Care appointment #{{booking_id}} confirmed for {{scheduled_date}} ({{time_slot}}). Dispatch team notified!', 1),
('PROVIDER_EN_ROUTE', 'push_fcm', '{{provider_name}} is on the way!', 'Your clinician is {{eta_minutes}} mins away. Share Arrival OTP {{arrival_otp}} when they reach your doorstep.', 1),
('CRITICAL_VITALS_ALERT', 'in_app', 'Critical Vitals Recorded', 'Abnormal {{vital_name}} ({{vital_value}}) logged for {{patient_name}}. Immediate doctor escalation is recommended.', 1);

-- ============================================================================
-- 10. 3NF HELPER VIEWS (DYNAMIC COMPUTATION LAYER)
-- ============================================================================

CREATE OR REPLACE VIEW `vw_booking_totals` AS
SELECT 
  b.id AS booking_id,
  b.patient_id,
  b.provider_id,
  b.scheduled_date,
  b.time_slot,
  b.status,
  COALESCE(SUM(bi.quantity * bi.unit_price), 0) AS base_price,
  b.platform_fee,
  b.discount,
  (COALESCE(SUM(bi.quantity * bi.unit_price), 0) + b.platform_fee - b.discount) AS total_amount
FROM `bookings` b
LEFT JOIN `booking_items` bi ON b.id = bi.booking_id
GROUP BY b.id;

CREATE OR REPLACE VIEW `vw_provider_summary` AS
SELECT 
  p.id AS provider_id,
  u.uid AS user_id,
  u.name,
  u.email,
  u.phone,
  p.title,
  TIMESTAMPDIFF(YEAR, p.date_of_birth, CURDATE()) AS age,
  p.experience_years,
  p.hourly_rate,
  p.is_available,
  COALESCE(ROUND(AVG(r.rating), 1), 5.0) AS rating,
  COUNT(DISTINCT r.id) AS review_count,
  COUNT(DISTINCT CASE WHEN b.status = 'completed' THEN b.id END) AS completed_visits,
  COALESCE((SELECT SUM(net_provider_earning) FROM provider_earning_ledger pel WHERE pel.provider_id = p.id AND pel.settlement_status = 'unsettled'), 0.00) AS pending_payout
FROM `providers` p
JOIN `users` u ON p.user_id = u.uid
LEFT JOIN `bookings` b ON p.id = b.provider_id
LEFT JOIN `reviews` r ON b.id = r.booking_id
GROUP BY p.id;

CREATE OR REPLACE VIEW `vw_consumer_service_catalog` AS
SELECT 
  s.id AS service_id,
  sc.consumer_group_title,
  sc.icon_slug,
  s.layman_title,
  s.layman_subtitle,
  s.name AS clinical_service_name,
  sc.category_code,
  sc.sub_category_name,
  s.priority,
  s.requires_prescription,
  s.is_price_on_request,
  s.search_synonyms,
  cdp.id AS duration_plan_id,
  cdp.duration_name,
  cdp.layman_label AS duration_display_label,
  cdp.use_case_badge,
  sad.is_default_selection,
  s.price AS base_unit_price_inr,
  CASE 
    WHEN s.is_price_on_request = 1 THEN 0
    WHEN cdp.pricing_mode = 'base_price' THEN s.price
    WHEN cdp.pricing_mode = 'flat_surcharge' THEN (s.price + cdp.surcharge_inr)
    WHEN cdp.pricing_mode = 'percentage_discount' THEN 
      ROUND((s.price * cdp.billing_days_multiplier) * (1 - (cdp.discount_pct / 100.0)), 0)
  END AS final_calculated_price_inr
FROM `service_pricing` s
JOIN `service_categories` sc ON s.category_id = sc.id
JOIN `service_allowed_durations` sad ON s.id = sad.service_id
JOIN `care_duration_plans` cdp ON sad.duration_plan_id = cdp.id
ORDER BY sc.id, s.popular DESC, cdp.sort_order ASC;

COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;