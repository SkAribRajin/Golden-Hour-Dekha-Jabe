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

-- Every event exactly as the city sent it. The primary key makes a repeated event harmless.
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
