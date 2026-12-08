CREATE TRIGGER IF NOT EXISTS trg_processed_donations_after_insert
AFTER INSERT ON processed_donations
WHEN NEW.accepted = 1
BEGIN
  UPDATE app_settings
     SET current_minor = current_minor + NEW.amount_minor,
         updated_at = CURRENT_TIMESTAMP
   WHERE id = 1;

  UPDATE integration_status
     SET last_message_at = NEW.received_at,
         last_donation_at = NEW.received_at,
         updated_at = CURRENT_TIMESTAMP
   WHERE id = 1;
END;
