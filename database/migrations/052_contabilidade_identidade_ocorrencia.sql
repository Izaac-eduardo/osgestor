BEGIN;

ALTER TABLE lancamentos_contabeis
  ADD COLUMN planilha_indice INTEGER NOT NULL DEFAULT 0;

ALTER TABLE lancamentos_contabeis
  DROP CONSTRAINT IF EXISTS lancamentos_contabeis_importacao_id_linha_original_key;

ALTER TABLE lancamentos_contabeis
  ADD CONSTRAINT lancamentos_contabeis_importacao_ocorrencia_key
  UNIQUE (importacao_id, planilha_indice, linha_original);

COMMIT;
