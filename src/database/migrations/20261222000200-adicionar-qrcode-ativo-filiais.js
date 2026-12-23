'use strict';

/**
 * QR Code da filial desligável (RN80): com `qrcode_ativo = false`, a página pública e os links da
 * filial respondem "não encontrado". Sem nenhuma liberação de link, a API ignora a coluna (RN82).
 *
 * Só expande: `ADD COLUMN ... NOT NULL DEFAULT true` é só metadado (PG 11+) e o código anterior ignora a
 * coluna. No down, e enquanto a API anterior estiver no ar, as filiais desligadas voltam a aparecer.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      ALTER TABLE filiais ADD COLUMN qrcode_ativo boolean NOT NULL DEFAULT true;

      COMMENT ON COLUMN filiais.qrcode_ativo IS
        'RN80: false = página pública e links da filial fora do ar (ignorado sem liberação, RN82)';
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      ALTER TABLE filiais DROP COLUMN qrcode_ativo;
    `);
  },
};
