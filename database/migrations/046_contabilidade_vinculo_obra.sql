BEGIN;

ALTER TABLE lancamentos_contabeis
  ADD COLUMN obra_id UUID NULL REFERENCES obras(id) ON DELETE RESTRICT,
  ADD COLUMN origem_vinculo_obra VARCHAR(30) NULL,
  ADD COLUMN data_referencia_obra DATE NULL,
  ADD CONSTRAINT lancamentos_contabeis_origem_obra_ck
    CHECK (origem_vinculo_obra IN ('ABASTECIMENTO', 'OS', 'LOTACAO', 'MANUAL'));

CREATE INDEX idx_lancamentos_contabeis_obra_data
  ON lancamentos_contabeis(obra_id, data_conta)
  WHERE obra_id IS NOT NULL;

COMMIT;
