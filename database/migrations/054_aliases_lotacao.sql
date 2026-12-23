BEGIN;

CREATE TABLE lotacao_obra_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  obra_id UUID NOT NULL REFERENCES obras(id) ON DELETE RESTRICT,
  nome_original VARCHAR(255) NOT NULL,
  nome_normalizado VARCHAR(255) NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT true,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX lotacao_obra_aliases_ativo_unico ON lotacao_obra_aliases(nome_normalizado) WHERE ativo;

COMMIT;
