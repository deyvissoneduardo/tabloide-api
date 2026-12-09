'use strict';

/**
 * WhatsApp por filial (RN62, RN63). Duas colunas opcionais em `filiais`:
 * - `whatsapp`: mesmo formato e CHECK de `lojistas.whatsapp` (+55, DDD e 8 ou 9 dígitos). A página
 *   pública confia nesse formato para montar o link `wa.me`. NULL = filial sem botão (RN63).
 * - `whatsapp_mensagem`: texto livre de até 500 caracteres. NULL = usar o texto padrão da API.
 *
 * Só expande: colunas NULL sem default são só metadado (sem reescrita da tabela) e o código anterior
 * as ignora. O CHECK em coluna nova e vazia não precisa de NOT VALID. O down perde os números e as
 * mensagens cadastrados (aceitável: o rollback de deploy não roda o down).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      ALTER TABLE filiais
        ADD COLUMN whatsapp varchar(20) NULL
          CONSTRAINT filiais_whatsapp_formato CHECK (whatsapp ~ '^\\+55[1-9][0-9]{9,10}$'),
        ADD COLUMN whatsapp_mensagem varchar(500) NULL;

      COMMENT ON COLUMN filiais.whatsapp IS
        'RN62: WhatsApp público da filial (+55DDDNÚMERO); null = sem botão na página (RN63)';
      COMMENT ON COLUMN filiais.whatsapp_mensagem IS
        'RN62: mensagem pré-preenchida do WhatsApp; null = texto padrão';
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      ALTER TABLE filiais DROP COLUMN whatsapp_mensagem, DROP COLUMN whatsapp;
    `);
  },
};
