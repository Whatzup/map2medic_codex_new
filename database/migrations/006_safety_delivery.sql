CREATE TABLE IF NOT EXISTS safety_delivery (
  escalation_id INT PRIMARY KEY,
  attempts INT NOT NULL DEFAULT 0,
  next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  notified_at DATETIME NULL,
  acknowledged_at DATETIME NULL,
  INDEX due (notified_at,next_attempt_at),
  FOREIGN KEY (escalation_id) REFERENCES visit_escalations(id)
) ENGINE=InnoDB;
