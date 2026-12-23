CREATE TABLE IF NOT EXISTS checkout_reservations (
 user_id VARCHAR(255) PRIMARY KEY,
 receipt CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
 snapshot JSON NOT NULL,
 state ENUM('CREATING','READY','UNCERTAIN','CAPTURED') NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY (receipt) REFERENCES checkout_intents(receipt)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS safety_history (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 escalation_id INT NOT NULL,
 actor_uid VARCHAR(255) NOT NULL,
 action ENUM('ACKNOWLEDGED','RESOLVED') NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY transition_once(escalation_id,action),
 FOREIGN KEY (escalation_id) REFERENCES visit_escalations(id)
) ENGINE=InnoDB;
INSERT INTO safety_delivery(escalation_id)
 SELECT e.id FROM visit_escalations e LEFT JOIN safety_delivery d ON d.escalation_id=e.id
 WHERE e.status='OPEN' AND d.escalation_id IS NULL;
