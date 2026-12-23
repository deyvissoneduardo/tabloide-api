import type { Funcionalidades } from '../domain/funcionalidades';

/** RN72: o painel só mostra a opção de link do que estiver liberado. */
export class FuncionalidadesView {
  linkProduto!: boolean;
  linkCategoria!: boolean;
}

export function funcionalidadesView(f: Funcionalidades): FuncionalidadesView {
  return { linkProduto: f.linkProduto, linkCategoria: f.linkCategoria };
}
