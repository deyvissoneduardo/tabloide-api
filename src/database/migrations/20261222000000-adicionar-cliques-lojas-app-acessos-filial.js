'use strict';

/**
 * Cliques nos botões das lojas de aplicativos da página pública (RN70, RN71), por filial, data e
 * hora locais, na mesma linha dos acessos e sem dado pessoal (RN51). O CHECK
 * `acessos_filial_algum_evento` passa a aceitar linha só com clique de loja: sem isso, um clique
 * numa hora sem acesso seria recusado.
 *
 * Só expande: o código anterior não lê nem grava as colunas novas, e o CHECK novo aceita tudo o que
 * o antigo aceitava. `ADD COLUMN ... NOT NULL DEFAULT 0` é só metadado (PG 11+); os CHECKs varrem a
 * tabela uma vez sob ACCESS EXCLUSIVE, num único ALTER. lock_timeout curto para não enfileirar o
 * upsert da página.
 *
 * ATENÇÃO, down: APAGA as linhas só com clique de loja e descarta essa contagem nas demais. Perda
 * aceita e documentada no plano (docs/plano_lojas_app/api.md, §5). O rollback de deploy não roda o down.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      ALTER TABLE acessos_filial
        ADD COLUMN cliques_loja_android integer NOT NULL DEFAULT 0
          CONSTRAINT acessos_filial_cliques_loja_android_check CHECK (cliques_loja_android >= 0),
        ADD COLUMN cliques_loja_ios integer NOT NULL DEFAULT 0
          CONSTRAINT acessos_filial_cliques_loja_ios_check CHECK (cliques_loja_ios >= 0),
        DROP CONSTRAINT acessos_filial_algum_evento,
        ADD CONSTRAINT acessos_filial_algum_evento CHECK (
          quantidade > 0 OR cliques_whatsapp > 0 OR cliques_loja_android > 0 OR cliques_loja_ios > 0
        );

      COMMENT ON COLUMN acessos_filial.cliques_loja_android IS
        'RN70: cliques no botão da Google Play da página pública na hora local da filial';
      COMMENT ON COLUMN acessos_filial.cliques_loja_ios IS
        'RN70: cliques no botão da App Store da página pública na hora local da filial';
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      DELETE FROM acessos_filial WHERE quantidade = 0 AND cliques_whatsapp = 0;

      ALTER TABLE acessos_filial
        DROP CONSTRAINT acessos_filial_algum_evento,
        ADD CONSTRAINT acessos_filial_algum_evento CHECK (quantidade > 0 OR cliques_whatsapp > 0),
        DROP COLUMN cliques_loja_android,
        DROP COLUMN cliques_loja_ios;
    `);
  },
};
