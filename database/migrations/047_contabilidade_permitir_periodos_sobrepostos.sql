BEGIN;

ALTER TABLE importacoes_contabeis
  DROP CONSTRAINT importacoes_contabeis_periodo_sem_sobreposicao_excl;

COMMIT;
