BEGIN;
ALTER TABLE lancamentos_contabeis
  ADD COLUMN evidencia_vinculo_obra JSONB,
  ADD COLUMN data_referencia_obra_estimada BOOLEAN;
COMMENT ON COLUMN lancamentos_contabeis.evidencia_vinculo_obra IS 'Evidências históricas ou atribuição manual, sem reprocessamento de registros anteriores.';
COMMIT;
