import type { Sequelize } from 'sequelize';

export interface AcessoSemeado {
  data: string;
  hora: number;
  quantidade: number;
  /** RN64: padrão 0. Linha só de clique: quantidade 0 e cliquesWhatsapp > 0. */
  cliquesWhatsapp?: number;
  /** RN70: padrão 0. */
  cliquesLojaAndroid?: number;
  cliquesLojaIos?: number;
}

/** Semeia séries de acessos direto no banco, como os upserts da página pública gravariam. */
export async function criarAcessos(
  sequelize: Sequelize,
  filial: { tenantId: string; filialId: string },
  acessos: AcessoSemeado[],
): Promise<void> {
  for (const a of acessos) {
    await sequelize.query(
      `INSERT INTO acessos_filial (tenant_id, filial_id, data, hora, quantidade, cliques_whatsapp,
                                   cliques_loja_android, cliques_loja_ios)
       VALUES (:tenantId, :filialId, :data, :hora, :quantidade, :cliquesWhatsapp,
               :cliquesLojaAndroid, :cliquesLojaIos)`,
      { replacements: { ...filial, cliquesWhatsapp: 0, cliquesLojaAndroid: 0, cliquesLojaIos: 0, ...a } },
    );
  }
}

export async function lerAcessos(sequelize: Sequelize, filialId: string) {
  const [linhas] = await sequelize.query(
    `SELECT to_char(data, 'YYYY-MM-DD') AS data, hora, quantidade
     FROM acessos_filial WHERE filial_id = :filialId ORDER BY data, hora`,
    { replacements: { filialId } },
  );
  return linhas as Array<{ data: string; hora: number; quantidade: number }>;
}

/** Como `lerAcessos`, com os cliques no WhatsApp (RN64). */
export async function lerAcessosECliques(sequelize: Sequelize, filialId: string) {
  const [linhas] = await sequelize.query(
    `SELECT to_char(data, 'YYYY-MM-DD') AS data, hora, quantidade, cliques_whatsapp AS "cliquesWhatsapp"
     FROM acessos_filial WHERE filial_id = :filialId ORDER BY data, hora`,
    { replacements: { filialId } },
  );
  return linhas as Array<{ data: string; hora: number; quantidade: number; cliquesWhatsapp: number }>;
}

/** Como `lerAcessos`, com os cliques nas lojas de aplicativos (RN70). */
export async function lerCliquesLojasApp(sequelize: Sequelize, filialId: string) {
  const [linhas] = await sequelize.query(
    `SELECT to_char(data, 'YYYY-MM-DD') AS data, hora, quantidade,
            cliques_loja_android AS android, cliques_loja_ios AS ios
     FROM acessos_filial WHERE filial_id = :filialId ORDER BY data, hora`,
    { replacements: { filialId } },
  );
  return linhas as Array<{ data: string; hora: number; quantidade: number; android: number; ios: number }>;
}
