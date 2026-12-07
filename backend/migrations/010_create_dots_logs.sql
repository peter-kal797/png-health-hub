CREATE TABLE IF NOT EXISTS dots_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id VARCHAR(50) NOT NULL,
    observed_by VARCHAR(150) NOT NULL,
    observed_date DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);