-- One play of a problem. The city reuses names such as R-1, so each run also gets our own id.
CREATE TABLE IF NOT EXISTS runs (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  city_url           TEXT NOT NULL,
  city_run_id        TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'JOINING' CHECK (status IN ('JOINING', 'RUNNING', 'ENDED')),
  seconds_per_minute DOUBLE PRECISION,
  ends_at            TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every event as the city sent it, with phone numbers hidden. The primary key makes a repeated event harmless.
CREATE TABLE IF NOT EXISTS events (
  run_id       BIGINT NOT NULL REFERENCES runs(id),
  n            INTEGER NOT NULL,
  kind         TEXT NOT NULL,
  city_time    TIMESTAMPTZ NOT NULL,
  payload      JSONB NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  PRIMARY KEY (run_id, n)
);

CREATE INDEX IF NOT EXISTS events_waiting ON events (run_id, n) WHERE processed_at IS NULL;

-- One matter, possibly with several callers. This is our own file; the city's case id is added when we act.
CREATE TABLE IF NOT EXISTS cases (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id      BIGINT NOT NULL REFERENCES runs(id),
  kind        TEXT NOT NULL,
  summary     TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  payments    JSONB NOT NULL DEFAULT '[]',
  trail       JSONB,
  facts       JSONB,
  judgement   JSONB,
  unsure      JSONB NOT NULL DEFAULT '[]',
  opened_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Customer messages and how far we are with each. After a restart, unfinished ones continue.
CREATE TABLE IF NOT EXISTS messages (
  run_id      BIGINT NOT NULL REFERENCES runs(id),
  message_id  TEXT NOT NULL,
  case_id     BIGINT REFERENCES cases(id),
  bank        TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  payload     JSONB NOT NULL,
  reading     JSONB,
  status      TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'READ', 'DONE', 'FAILED')),
  PRIMARY KEY (run_id, message_id)
);

-- What we did, in order, for the officer who reviews it. `reason` says why.
CREATE TABLE IF NOT EXISTS steps (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id     BIGINT NOT NULL REFERENCES runs(id),
  message_id TEXT NOT NULL,
  actor      TEXT NOT NULL CHECK (actor IN ('AI', 'CODE', 'CITY')),
  title      TEXT NOT NULL,
  result     TEXT NOT NULL,
  reason     TEXT,
  evidence   JSONB NOT NULL DEFAULT '[]',
  failed     BOOLEAN NOT NULL DEFAULT false,
  city_time  TIMESTAMPTZ,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS steps_by_message ON steps (run_id, message_id, id);

-- Every AI request with its estimated cost. `request_hash` is set only when the answer passed our checks.
CREATE TABLE IF NOT EXISTS ai_calls (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id        BIGINT NOT NULL REFERENCES runs(id),
  message_id    TEXT NOT NULL,
  task          TEXT NOT NULL,
  model         TEXT NOT NULL,
  key_number    INTEGER NOT NULL,
  input_tokens  INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_usd      DOUBLE PRECISION NOT NULL,
  ms            INTEGER NOT NULL,
  request_hash  TEXT,
  answer        TEXT NOT NULL,
  problems      JSONB NOT NULL DEFAULT '[]',
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_calls_by_message ON ai_calls (run_id, message_id);

ALTER TABLE ai_calls ALTER COLUMN run_id DROP NOT NULL;
ALTER TABLE ai_calls ALTER COLUMN message_id DROP NOT NULL;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS city_case_id TEXT;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS outcome TEXT;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS message_to_caller TEXT;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS report_to_bank TEXT;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS linked_cases JSONB NOT NULL DEFAULT '[]';
ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply TEXT;
ALTER TABLE steps ADD COLUMN IF NOT EXISTS documents JSONB NOT NULL DEFAULT '[]';

-- The bank documents. `run_id` is set only for a document that a bank issued during that run.
CREATE TABLE IF NOT EXISTS documents (
  id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id    BIGINT REFERENCES runs(id),
  doc_id    TEXT NOT NULL,
  issuer    TEXT NOT NULL,
  title     TEXT NOT NULL,
  issued    DATE NOT NULL,
  effective DATE NOT NULL,
  replaces  TEXT,
  body      TEXT NOT NULL,
  UNIQUE NULLS NOT DISTINCT (run_id, doc_id)
);

-- Documents a bank withdrew during a run. They stay valid in every other run.
CREATE TABLE IF NOT EXISTS withdrawn_documents (
  run_id BIGINT NOT NULL REFERENCES runs(id),
  doc_id TEXT NOT NULL,
  PRIMARY KEY (run_id, doc_id)
);

-- What the AI understood from a bank's documents. The fingerprint changes when the documents do.
CREATE TABLE IF NOT EXISTS rule_cards (
  bank        TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  card        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bank, fingerprint)
);

-- Every action we ask of the city, saved before it is sent. After a crash, `name` finds it again.
CREATE TABLE IF NOT EXISTS actions (
  id             UUID PRIMARY KEY,
  run_id         BIGINT NOT NULL REFERENCES runs(id),
  case_id        BIGINT NOT NULL REFERENCES cases(id),
  name           TEXT NOT NULL,
  body           JSONB NOT NULL,
  city_action_id TEXT,
  ready_at       TIMESTAMPTZ,
  result         JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (case_id, name)
);
CREATE INDEX IF NOT EXISTS actions_by_city_id ON actions (run_id, city_action_id);

CREATE TABLE IF NOT EXISTS freezes (
  run_id     BIGINT NOT NULL REFERENCES runs(id),
  case_id    BIGINT NOT NULL REFERENCES cases(id),
  freeze_id  TEXT NOT NULL,
  account_id TEXT NOT NULL,
  bank       TEXT NOT NULL,
  amount     INTEGER NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('TEMPORARY', 'PERMANENT')),
  status     TEXT NOT NULL CHECK (status IN ('ACTIVE', 'UNDER_REVIEW', 'LAPSED', 'RELEASED')),
  basis      TEXT NOT NULL,
  trace      JSONB NOT NULL DEFAULT '[]',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, freeze_id)
);

-- What callers told us or sent later. Only claims, but banks accept them as evidence.
CREATE TABLE IF NOT EXISTS caller_updates (
  run_id     BIGINT NOT NULL REFERENCES runs(id),
  message_id TEXT NOT NULL,
  info       TEXT NOT NULL,
  answer     JSONB NOT NULL,
  PRIMARY KEY (run_id, message_id, info)
);

-- Short messages a bank writes in its portal. They help to answer questions, and never allow a freeze.
CREATE TABLE IF NOT EXISTS notices (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bank       TEXT NOT NULL,
  text       TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ
);

-- Portal accounts. An officer belongs to one bank. The admin has no bank and is created from the server's settings.
CREATE TABLE IF NOT EXISTS officers (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('ADMIN', 'OFFICER')),
  bank          TEXT,
  status        TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'REJECTED')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((role = 'ADMIN') = (bank IS NULL))
);

-- A bank without a row has never used the portal. Suspending closes only the portal. The fraud work goes on.
CREATE TABLE IF NOT EXISTS bank_access (
  bank   TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED'))
);

-- Only a hash of the session token is kept, so a copy of this table can't be used to sign in.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  officer_id BIGINT NOT NULL REFERENCES officers(id),
  expires_at TIMESTAMPTZ NOT NULL
);

-- Who approved, suspended or restored whom, and who changed a notice.
CREATE TABLE IF NOT EXISTS portal_log (
  id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE notices ADD COLUMN IF NOT EXISTS replaces BIGINT REFERENCES notices(id);
ALTER TABLE notices ADD COLUMN IF NOT EXISTS written_by TEXT;
CREATE INDEX IF NOT EXISTS messages_by_case ON messages (case_id);
CREATE INDEX IF NOT EXISTS freezes_by_case ON freezes (case_id);

-- An officer says that a decision was wrong, and why. Later cases in a similar situation get it as advice.
ALTER TABLE cases ADD COLUMN IF NOT EXISTS situation JSONB;
CREATE TABLE IF NOT EXISTS corrections (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id    BIGINT NOT NULL REFERENCES cases(id),
  bank       TEXT NOT NULL,
  written_by TEXT NOT NULL,
  was        TEXT NOT NULL,
  should_be  TEXT NOT NULL,
  why        TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ
);
