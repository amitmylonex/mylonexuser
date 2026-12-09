-- Additive patch; run using psql --single-transaction -v ON_ERROR_STOP=1.
-- Apply before deploying the API. Never db push this partial legacy projection.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "BuyerProfile" ADD COLUMN IF NOT EXISTS whatsapp_consent BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS buyer_acknowledgements (
  id TEXT PRIMARY KEY,
  "buyerId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
  "rfqNumbers" TEXT[] NOT NULL,
  recipient TEXT,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  "messageId" TEXT UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "errorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS buyer_acknowledgements_status_nextAttemptAt_idx
  ON buyer_acknowledgements(status, "nextAttemptAt");
