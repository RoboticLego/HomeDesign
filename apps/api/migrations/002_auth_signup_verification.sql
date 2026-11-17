-- Accounts: password login with mandatory 2FA, password reset, and self-service
-- signup for retailers and designers. Designers must pass verification review
-- before they can subscribe and see the brief board.

ALTER TABLE users
  ADD COLUMN password_hash         text,
  ADD COLUMN email_verified_at     timestamptz,
  ADD COLUMN phone                 text,
  -- Authenticator-app 2FA. Secrets are AES-GCM encrypted with AUTH_ENCRYPTION_KEY.
  ADD COLUMN totp_secret_enc       text,
  ADD COLUMN totp_pending_enc      text,   -- set during enrollment, before confirmation
  ADD COLUMN totp_enabled_at       timestamptz,
  ADD COLUMN totp_last_step        bigint;  -- blocks replay of an already-used code

-- Emails are compared case-insensitively.
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  user_agent    text,
  ip            text
);
CREATE INDEX ON sessions (user_id);

-- One outstanding email-confirmation code per user.
CREATE TABLE email_verifications (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    integer NOT NULL DEFAULT 0,
  sent_at     timestamptz NOT NULL DEFAULT now()
);

-- Password accepted, second factor still outstanding.
CREATE TABLE login_challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  method      text NOT NULL,          -- totp | email
  code_hash   text,                   -- email method only
  attempts    integer NOT NULL DEFAULT 0,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL
);
CREATE INDEX ON login_challenges (user_id);

CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON password_resets (user_id);

CREATE TABLE recovery_codes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   text NOT NULL,
  used_at     timestamptz
);
CREATE INDEX ON recovery_codes (user_id);

CREATE TABLE retailer_profiles (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  business_name  text NOT NULL,
  business_type  text NOT NULL,
  website        text,
  city           text NOT NULL,
  country        char(2) NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE designer_verification_status AS ENUM (
  'unverified',      -- account created; email not confirmed or checks not run yet
  'pending_review',  -- email confirmed and checks run; waiting for an admin
  'approved',
  'rejected'
);

CREATE TABLE designer_profiles (
  user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  legal_name            text NOT NULL,
  studio_name           text,
  country               char(2) NOT NULL,
  city                  text NOT NULL,
  website               text,
  portfolio_urls        text[] NOT NULL DEFAULT '{}',
  years_experience      integer NOT NULL,
  specialties           text[] NOT NULL DEFAULT '{}',
  registry              text NOT NULL,      -- uk_companies_house | eu_vies | none
  registration_number   text,
  professional_body     text,               -- e.g. BIID, RIBA, IIDA, CSD
  membership_number     text,
  domain_token          text NOT NULL,      -- expected in a DNS TXT record on the website domain
  verification_status   designer_verification_status NOT NULL DEFAULT 'unverified',
  submitted_at          timestamptz,
  reviewed_by           uuid REFERENCES users(id),
  reviewed_at           timestamptz,
  review_notes          text,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON designer_profiles (verification_status, submitted_at);

-- Append-only log of every automated check, kept for audit.
CREATE TABLE verification_checks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  check_type  text NOT NULL,   -- email | email_domain | registry | domain_dns
  status      text NOT NULL,   -- passed | warning | failed | skipped | error
  summary     text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}',
  checked_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON verification_checks (user_id, checked_at DESC);
