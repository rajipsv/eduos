-- CBSE schools the platform owner contacts by hand (customer discovery). Private to the
-- platform owner; never shown on the public site.
CREATE TABLE IF NOT EXISTS platform_schools (
  id TEXT PRIMARY KEY,                       -- CBSE affiliation number
  data JSONB NOT NULL,                       -- name, principal, district, state, pin, address, mobile, email, web
  status TEXT NOT NULL DEFAULT 'new',        -- new | contacted | not_interested
  contacted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS platform_schools_status_idx ON platform_schools (status);
CREATE INDEX IF NOT EXISTS platform_schools_district_idx ON platform_schools ((data->>'district'));
