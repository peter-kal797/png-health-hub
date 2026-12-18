-- The bills table was created without an id column.
-- Add it as a UUID primary key with a default value.
ALTER TABLE bills ADD COLUMN IF NOT EXISTS id UUID;
UPDATE bills SET id = gen_random_uuid() WHERE id IS NULL;
ALTER TABLE bills ALTER COLUMN id SET NOT NULL;
ALTER TABLE bills ADD PRIMARY KEY (id);