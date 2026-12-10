BEGIN;

ALTER TABLE servicos_os_execucoes
  ALTER COLUMN fim DROP NOT NULL;

COMMENT ON COLUMN servicos_os_execucoes.fim IS 'Término informado pela origem; NULL representa execução incompleta, sem duração calculável.';

COMMIT;
