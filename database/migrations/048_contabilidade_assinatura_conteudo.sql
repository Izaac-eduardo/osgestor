BEGIN;

ALTER TABLE lancamentos_contabeis
ADD COLUMN assinatura_conteudo TEXT
GENERATED ALWAYS AS (
  encode(digest(dados_originais::text, 'sha256'), 'hex')
) STORED;

CREATE INDEX idx_lancamentos_contabeis_assinatura
ON lancamentos_contabeis(assinatura_conteudo);

COMMIT;