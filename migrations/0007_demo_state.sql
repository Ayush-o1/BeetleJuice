-- Bookkeeping for the public demo (DEMO_MODE=true): when the synthetic data set was last rebuilt.
-- One row at most. Unused outside demo mode.
CREATE TABLE demo_state (
  id            smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_reset_at timestamptz NOT NULL
);
