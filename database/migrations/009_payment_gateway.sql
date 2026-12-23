ALTER TABLE payment_transactions MODIFY gateway_name
 ENUM('razorpay','phonepe','stripe','cash_on_visit','payu') NOT NULL DEFAULT 'razorpay';
