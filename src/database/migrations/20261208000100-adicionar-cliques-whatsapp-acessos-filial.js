'use strict';

/**
 * Cliques no botão de WhatsApp da página pública (RN64–RN66), na mesma granularidade dos acessos
 * (filial, data e hora locais; sem dado pessoal, RN51). Um clique numa hora sem acesso cria uma
 * linha com `quantidade = 0` pelo upsert do clique; por isso o CHECK `quantidade > 0` (criado sem
 * nome; o padrão do Postgres seria `acessos_filial_quantidade_check`, mas o up o localiza pelo
 * conteúdo em pg_constraint) vira `acessos_filial_quantidade_check CHECK (quantidade >= 0)`, e uma
 * linha precisa ter ao menos um evento (`acessos_filial_algum_evento`).
 *
 * Só expande: o código anterior não lê nem grava a coluna nova, e as somas de `quantidade` não
 * mudam com linhas de quantidade 0. `ADD COLUMN ... NOT NULL DEFAULT 0` é só metadado (PG 11+);
 * os CHECKs varrem a tabela uma vez sob ACCESS EXCLUSIVE, num único ALTER (no máximo 24 linhas por
 * filial por dia: varredura curta). lock_timeout curto para não enfileirar o upsert da página.
 *
 * ATENÇÃO, down: APAGA as linhas só de cliques (`quantidade = 0`) para voltar ao CHECK
 * `quantidade > 0`, e descarta a contagem de cliques das demais. Perda aceita e documentada no plano
 * (docs/plano_whatsapp_filial/api.md, W5). O rollback de deploy não roda o down.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      -- o CHECK original foi criado sem nome (20261110000000): acha pelo conteúdo, não pelo nome
      -- presumido, e falha alto se não achar (senão o upsert do clique violaria quantidade > 0)
      DO $$
      DECLARE
        nome text;
      BEGIN
        SELECT conname INTO nome FROM pg_constraint
         WHERE conrelid = 'acessos_filial'::regclass AND contype = 'c'
           AND pg_get_constraintdef(oid) = 'CHECK ((quantidade > 0))';
        IF nome IS NULL THEN
          RAISE EXCEPTION 'CHECK (quantidade > 0) de acessos_filial não encontrado';
        END IF;
        EXECUTE format('ALTER TABLE acessos_filial DROP CONSTRAINT %I', nome);
      END $$;

      ALTER TABLE acessos_filial
        ADD COLUMN cliques_whatsapp integer NOT NULL DEFAULT 0
          CONSTRAINT acessos_filial_cliques_whatsapp_check CHECK (cliques_whatsapp >= 0),
        ADD CONSTRAINT acessos_filial_quantidade_check CHECK (quantidade >= 0),
        ADD CONSTRAINT acessos_filial_algum_evento CHECK (quantidade > 0 OR cliques_whatsapp > 0);

      COMMENT ON COLUMN acessos_filial.cliques_whatsapp IS
        'RN64: cliques no botão de WhatsApp da página pública na hora local da filial';
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      DELETE FROM acessos_filial WHERE quantidade = 0;

      ALTER TABLE acessos_filial
        DROP CONSTRAINT acessos_filial_algum_evento,
        DROP CONSTRAINT acessos_filial_quantidade_check,
        ADD CONSTRAINT acessos_filial_quantidade_check CHECK (quantidade > 0),
        DROP COLUMN cliques_whatsapp;
    `);
  },
};
