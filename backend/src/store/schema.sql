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
