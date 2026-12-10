BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE importacoes_lotacao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  arquivo_nome TEXT NOT NULL,
  hash_arquivo CHAR(64) NOT NULL,
  arquivo_original BYTEA NOT NULL,
  data_referencia DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'EM_REVISAO' CHECK(status IN ('EM_REVISAO','CONFIRMADA')),
  previa JSONB NOT NULL,
  resultado JSONB,
  criado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(hash_arquivo,data_referencia)
);
CREATE TABLE frotas_lotacoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  frota_id UUID NOT NULL REFERENCES frotas(id) ON DELETE RESTRICT,
  obra_id UUID NOT NULL REFERENCES obras(id) ON DELETE RESTRICT,
  data_inicio DATE NOT NULL,
  data_fim DATE,
  origem TEXT NOT NULL CHECK(origem IN ('IMPORTACAO','MANUAL')),
  importacao_id UUID REFERENCES importacoes_lotacao(id) ON DELETE RESTRICT,
  usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  data_observada DATE NOT NULL,
  ultima_observacao DATE NOT NULL,
  data_efetiva_conhecida BOOLEAN NOT NULL DEFAULT false,
  justificativa TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(data_fim IS NULL OR data_fim>=data_inicio),
  CHECK(data_observada>=data_inicio AND ultima_observacao>=data_observada),
  CONSTRAINT frotas_lotacoes_sem_sobreposicao EXCLUDE USING gist (frota_id WITH =, daterange(data_inicio,data_fim,'[]') WITH &&)
);
COMMENT ON COLUMN frotas_lotacoes.data_fim IS 'Último dia de vigência, inclusive. NULL representa vigência aberta.';
COMMENT ON COLUMN frotas_lotacoes.data_observada IS 'Data em que a nova lotação foi observada; não presume a data real da transferência.';
CREATE INDEX frotas_lotacoes_frota_inicio ON frotas_lotacoes(frota_id,data_inicio);
COMMIT;
