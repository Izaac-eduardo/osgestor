BEGIN;

CREATE TABLE previas_contabeis (
    token TEXT PRIMARY KEY,
    arquivo_nome TEXT NOT NULL,
    arquivo_original BYTEA NOT NULL,
    hash_arquivo CHAR(64) NOT NULL,
    hash_lancamentos CHAR(64) NOT NULL,
    previa JSONB NOT NULL,
    resultado JSONB,
    status VARCHAR(30) NOT NULL DEFAULT 'EM_REVISAO',
    criado_por TEXT,
    atualizado_por TEXT,
    versao INTEGER NOT NULL DEFAULT 1,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT previas_contabeis_status_ck CHECK (
        status IN (
            'EM_REVISAO',
            'PARCIALMENTE_IMPORTADA',
            'CONFIRMADA',
            'CANCELADA'
        )
    )
);

CREATE INDEX idx_previas_contabeis_status
    ON previas_contabeis(status, atualizado_em DESC);

CREATE INDEX idx_previas_contabeis_hash
    ON previas_contabeis(hash_arquivo);

COMMIT;