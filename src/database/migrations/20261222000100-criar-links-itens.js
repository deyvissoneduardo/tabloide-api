'use strict';

/**
 * Link e QR Code próprios de produto e de categoria (RN72–RN83). O código é único entre os dois tipos
 * e nunca muda (RN73); `acessos` é só um total, sem dado pessoal (RN77, RN51). Tabela à parte, e não
 * colunas em produtos/categorias, para a contagem não travar a linha que o lojista edita.
 *
 * Só expande: o código anterior ignora a tabela. Sem paranoid: excluir o item não apaga o link, que o
 * QR Code impresso ainda usa para mostrar o aviso (RN75).
 *
 * ATENÇÃO, down: APAGA os endereços, sem volta. Os QR Codes já impressos passam a abrir só a página da
 * filial. O rollback de deploy não roda o down.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      CREATE TABLE links_itens (
        codigo        varchar(8)  PRIMARY KEY,
        tenant_id     uuid        NOT NULL REFERENCES lojistas(id),
        filial_id     uuid        NOT NULL REFERENCES filiais(id),
        produto_id    uuid        NULL REFERENCES produtos(id),
        categoria_id  uuid        NULL REFERENCES categorias(id),
        ativo         boolean     NOT NULL DEFAULT true,
        acessos       integer     NOT NULL DEFAULT 0,
        created_at    timestamptz NOT NULL DEFAULT now(),
        updated_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT links_itens_um_alvo_ck CHECK (num_nonnulls(produto_id, categoria_id) = 1),
        CONSTRAINT links_itens_acessos_ck CHECK (acessos >= 0),
        CONSTRAINT links_itens_codigo_formato_ck
          CHECK (codigo ~ '^[23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ]{8}$'),
        CONSTRAINT links_itens_produto_uk UNIQUE (produto_id),
        CONSTRAINT links_itens_categoria_uk UNIQUE (categoria_id)
      );

      CREATE INDEX links_itens_filial_idx ON links_itens (tenant_id, filial_id);

      -- RLS sem políticas: bloqueia o acesso direto pelo Supabase; o dono (a API) não é afetado
      ALTER TABLE links_itens ENABLE ROW LEVEL SECURITY;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP TABLE links_itens;');
  },
};
