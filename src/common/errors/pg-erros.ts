import { AppError } from './app.error';
import { CodigoErro } from './codigos-erro';

/** Constraints UNIQUE com código de negócio próprio. */
export const UNIQUE_PARA_CODIGO: Record<string, CodigoErro> = {
  lojistas_email_key: CodigoErro.EMAIL_JA_CADASTRADO,
  // tratada com nova tentativa no FiliaisService; se chegar aqui é bug
  filiais_codigo_publico_uk: CodigoErro.ERRO_INTERNO,
  categorias_filial_nome_uk: CodigoErro.CATEGORIA_JA_EXISTE,
  // colisão de código: tratada com nova tentativa no LinksService; as outras, pelo ON CONFLICT
  links_itens_pkey: CodigoErro.ERRO_INTERNO,
  links_itens_produto_uk: CodigoErro.ERRO_INTERNO,
  links_itens_categoria_uk: CodigoErro.ERRO_INTERNO,
};

/** Constraints EXCLUDE com código de negócio próprio. */
export const EXCLUSAO_PARA_CODIGO: Record<string, CodigoErro> = {
  panfletos_periodo_sem_sobreposicao: CodigoErro.PANFLETO_PERIODO_SOBREPOSTO,
};

/** Constraints CHECK com código de negócio próprio. As fases seguintes acrescentam entradas. */
export const CONSTRAINT_PARA_CODIGO: Record<string, CodigoErro> = {
  filiais_nome_nao_vazio_ck: CodigoErro.VALIDACAO_INVALIDA,
  filial_enderecos_cep_formato_ck: CodigoErro.VALIDACAO_INVALIDA,
  filial_enderecos_campos_nao_vazios_ck: CodigoErro.VALIDACAO_INVALIDA,
  // bugs do gerador de código ou do service de auditoria, não do usuário
  filiais_codigo_publico_formato_ck: CodigoErro.ERRO_INTERNO,
  auditoria_entidade_ck: CodigoErro.ERRO_INTERNO,
  panfletos_datas_validas: CodigoErro.DATA_LIMITE_INVALIDA,
  categorias_nome_nao_vazio_ck: CodigoErro.VALIDACAO_INVALIDA,
  produtos_nome_nao_vazio_ck: CodigoErro.VALIDACAO_INVALIDA,
  produtos_preco_promocional_ck: CodigoErro.VALIDACAO_INVALIDA,
  produtos_preco_original_ck: CodigoErro.PRECO_ORIGINAL_INVALIDO,
  produtos_preco_original_max_ck: CodigoErro.VALIDACAO_INVALIDA,
  produtos_datas_ck: CodigoErro.DATA_LIMITE_INVALIDA,
  // posição negativa só acontece por bug (RN45)
  categorias_posicao_ck: CodigoErro.ERRO_INTERNO,
  produtos_posicao_ck: CodigoErro.ERRO_INTERNO,
  // o tipo vem dos magic bytes, nunca do usuário (RN13)
  panfletos_tipo_arquivo_ck: CodigoErro.ERRO_INTERNO,
  // o código vem do gerador e o alvo do service: só falham por bug (RN73)
  links_itens_um_alvo_ck: CodigoErro.ERRO_INTERNO,
  links_itens_acessos_ck: CodigoErro.ERRO_INTERNO,
  links_itens_codigo_formato_ck: CodigoErro.ERRO_INTERNO,
};

interface ErroPg {
  parent?: { code?: string; constraint?: string };
  original?: { code?: string; constraint?: string };
}

export function traduzirErroPg(err: unknown): AppError | null {
  if (typeof err !== 'object' || err === null) return null;
  const pg = (err as ErroPg).parent ?? (err as ErroPg).original;
  if (!pg?.code) return null;
  const constraint = pg.constraint ?? '';

  switch (pg.code) {
    case '23505':
      return new AppError(UNIQUE_PARA_CODIGO[constraint] ?? CodigoErro.VALIDACAO_INVALIDA);
    case '23P01':
      return new AppError(EXCLUSAO_PARA_CODIGO[constraint] ?? CodigoErro.VALIDACAO_INVALIDA);
    case '23514':
      return new AppError(CONSTRAINT_PARA_CODIGO[constraint] ?? CodigoErro.VALIDACAO_INVALIDA);
    case '23503':
      return new AppError(CodigoErro.RECURSO_NAO_ENCONTRADO);
    default:
      return null;
  }
}
