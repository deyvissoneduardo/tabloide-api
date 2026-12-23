import type { CreationOptional } from 'sequelize';
import { Column, DataType, HasOne, Model, PrimaryKey, Table } from 'sequelize-typescript';
import { TenantScoped } from '../../../database/tenant-scoped.decorator';
import { FilialEndereco } from './filial-endereco.model';

export interface AtributosFilial {
  id: string;
  tenantId: string;
  nome: string;
  fusoHorario: string;
  codigoPublico: string;
  /** RN44: mostrar só o panfleto vigente na página pública desta filial. */
  sePanfleto: boolean;
  /** RN62: +55DDDNÚMERO; null = sem botão de WhatsApp na página pública (RN63). */
  whatsapp: string | null;
  /** RN62: mensagem pré-preenchida (até 500); null = texto padrão. */
  whatsappMensagem: string | null;
  /** RN80: false tira a página da filial e os links dela do ar (ver qrCodeDaFilialAtivo, RN82). */
  qrcodeAtivo: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export type AtributosCriacaoFilial = Omit<
  AtributosFilial,
  'sePanfleto' | 'whatsapp' | 'whatsappMensagem' | 'qrcodeAtivo' | 'createdAt' | 'updatedAt' | 'deletedAt'
> &
  Partial<Pick<AtributosFilial, 'sePanfleto' | 'whatsapp' | 'whatsappMensagem' | 'qrcodeAtivo'>>;

/** Vitrine independente do lojista (RN09–RN11). Exclusão lógica (RN25). */
@TenantScoped()
@Table({ tableName: 'filiais', paranoid: true })
export class Filial extends Model<AtributosFilial, AtributosCriacaoFilial> {
  @PrimaryKey
  @Column(DataType.UUID)
  declare id: string;

  @Column(DataType.UUID)
  declare tenantId: string;

  @Column(DataType.STRING(120))
  declare nome: string;

  @Column(DataType.STRING(64))
  declare fusoHorario: string;

  @Column(DataType.STRING(8))
  declare codigoPublico: string;

  @Column(DataType.BOOLEAN)
  declare sePanfleto: CreationOptional<boolean>;

  @Column(DataType.STRING(20))
  declare whatsapp: CreationOptional<string | null>;

  @Column(DataType.STRING(500))
  declare whatsappMensagem: CreationOptional<string | null>;

  @Column(DataType.BOOLEAN)
  declare qrcodeAtivo: CreationOptional<boolean>;

  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
  declare deletedAt: CreationOptional<Date | null>;

  /** Ausente em filiais anteriores ao endereço estruturado. */
  @HasOne(() => FilialEndereco)
  declare endereco?: FilialEndereco | null;
}
