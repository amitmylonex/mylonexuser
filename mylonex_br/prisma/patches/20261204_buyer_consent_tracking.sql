-- Additive patch for the partial legacy projection. Apply transactionally before deploying.
-- Does not change existing consent values or manufacture historical consent evidence.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "BuyerProfile"
  ADD COLUMN IF NOT EXISTS whatsapp_consent_at TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS whatsapp_consent_source TEXT;
