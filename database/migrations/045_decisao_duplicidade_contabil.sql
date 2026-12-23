BEGIN;

ALTER TABLE lancamentos_contabeis
  ADD COLUMN IF NOT EXISTS decisao_duplicidade VARCHAR(20),
  ADD COLUMN IF NOT EXISTS duplicidade_decidida_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS duplicidade_decidida_em TIMESTAMPTZ;

ALTER TABLE lancamentos_contabeis
  ADD CONSTRAINT lancamentos_contabeis_decisao_duplicidade_ck
  CHECK (decisao_duplicidade IS NULL OR decisao_duplicidade IN ('APROVADA', 'DESCONSIDERADA'));

CREATE INDEX IF NOT EXISTS idx_lancamentos_contabeis_decisao_duplicidade
  ON lancamentos_contabeis(decisao_duplicidade);

COMMIT;
