CREATE TABLE IF NOT EXISTS app_usage (
  id BIGSERIAL PRIMARY KEY,
  day DATE NOT NULL,
  app_name TEXT NOT NULL,
  minutes INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS app_usage_day_app_idx ON app_usage (day, app_name);
