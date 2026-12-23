BEGIN;

ALTER TABLE importacoes_lotacao
  DROP CONSTRAINT importacoes_lotacao_status_check,
  ADD CONSTRAINT importacoes_lotacao_status_check CHECK(status IN ('EM_REVISAO','CONFIRMADA','CANCELADA'));

COMMIT;
