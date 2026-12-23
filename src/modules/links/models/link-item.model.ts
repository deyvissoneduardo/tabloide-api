import type { CreationOptional } from 'sequelize';
import { Column, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript';
import { TenantScoped } from '../../../database/tenant-scoped.decorator';

export interface AtributosLinkItem {
  /** Mesmo alfabeto e tamanho do código da filial; nunca muda (RN73). */
  codigo: string;
  tenantId: string;
  filialId: string;
  /** Exatamente um dos dois (CHECK links_itens_um_alvo_ck). */
  produtoId: string | null;
  categoriaId: string | null;
  ativo: boolean;
  /** RN77: total de aberturas; somado só pelo RegistroAcessosLinkService. */
  acessos: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Link e QR Code próprios de um produto ou de uma categoria. Sem paranoid: sobrevive ao item (RN75). */
@TenantScoped()
@Table({ tableName: 'links_itens' })
export class LinkItem extends Model<AtributosLinkItem, AtributosLinkItem> {
  @PrimaryKey
  @Column(DataType.STRING(8))
  declare codigo: string;

  @Column(DataType.UUID)
  declare tenantId: string;

  @Column(DataType.UUID)
  declare filialId: string;

  @Column(DataType.UUID)
  declare produtoId: string | null;

  @Column(DataType.UUID)
  declare categoriaId: string | null;

  @Column(DataType.BOOLEAN)
  declare ativo: boolean;

  @Column(DataType.INTEGER)
  declare acessos: number;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}
