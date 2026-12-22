import type { CreationOptional } from 'sequelize';
import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';
import { TenantScoped } from '../../../database/tenant-scoped.decorator';
import type { DataISO } from '../../../common/utils/date-only';

export interface AtributosAcessoFilial {
  tenantId: string;
  filialId: string;
  data: DataISO;
  hora: number;
  quantidade: number;
  /** RN64: cliques no botão de WhatsApp na hora. Linha só de clique tem quantidade = 0. */
  cliquesWhatsapp: number;
  /** RN70: cliques no botão da Google Play na hora. */
  cliquesLojaAndroid: number;
  /** RN70: cliques no botão da App Store na hora. */
  cliquesLojaIos: number;
}

type ColunasDeClique = 'cliquesWhatsapp' | 'cliquesLojaAndroid' | 'cliquesLojaIos';

export type AtributosCriacaoAcessoFilial = Omit<AtributosAcessoFilial, ColunasDeClique> &
  Partial<Pick<AtributosAcessoFilial, ColunasDeClique>>;

/**
 * Acessos à página pública agregados por filial, data e hora locais (RN50–RN52). Sem dado pessoal.
 * A aplicação grava e lê por SQL cru com tenant_id explícito; o model documenta o schema e serve
 * a factories e asserts de teste. Não é paranoid: o lojista nunca apaga nem edita o contador.
 */
@TenantScoped()
@Table({ tableName: 'acessos_filial', timestamps: false, paranoid: false })
export class AcessoFilial extends Model<AtributosAcessoFilial, AtributosCriacaoAcessoFilial> {
  @Column(DataType.UUID)
  declare tenantId: string;

  @PrimaryKey
  @Column(DataType.UUID)
  declare filialId: string;

  @PrimaryKey
  @Column(DataType.DATEONLY)
  declare data: DataISO;

  @PrimaryKey
  @Column(DataType.SMALLINT)
  declare hora: number;

  @Column(DataType.INTEGER)
  declare quantidade: number;

  @Column(DataType.INTEGER)
  declare cliquesWhatsapp: CreationOptional<number>;

  @Column(DataType.INTEGER)
  declare cliquesLojaAndroid: CreationOptional<number>;

  @Column(DataType.INTEGER)
  declare cliquesLojaIos: CreationOptional<number>;
}
