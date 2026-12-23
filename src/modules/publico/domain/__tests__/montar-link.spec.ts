import { umProduto } from '../../services/__tests__/apoio';
import { montarLink } from '../montar-link';

describe('Funcionalidade: item do link na página pública (RN74, RN75)', () => {
  const vigentes = [
    umProduto('Café', 'Mercearia', { posicao: 1 }),
    umProduto('Arroz', 'Mercearia', { posicao: 0 }),
    umProduto('Sabão', 'Limpeza'),
  ];

  it('Dado um produto no ar, então 1 categoria com 1 produto', () => {
    const link = montarLink({ tipo: 'PRODUTO', itemId: 'id-Sabão' }, vigentes);
    expect(link).toMatchObject({ tipo: 'PRODUTO', disponivel: true });
    expect(link.disponivel && link.categorias.map((c) => [c.nome, c.produtos.map((p) => p.nome)])).toEqual([
      ['Limpeza', ['Sabão']],
    ]);
  });

  it('Dado uma categoria, então só os produtos vigentes dela, na ordem do lojista', () => {
    const link = montarLink({ tipo: 'CATEGORIA', itemId: 'c-Mercearia' }, vigentes);
    expect(link.disponivel && link.categorias.map((c) => [c.nome, c.produtos.map((p) => p.nome)])).toEqual([
      ['Mercearia', ['Arroz', 'Café']],
    ]);
  });

  it.each([
    ['produto agendado, vencido ou excluído', 'PRODUTO' as const, 'id-Fora'],
    ['categoria sem produto vigente ou excluída', 'CATEGORIA' as const, 'c-Vazia'],
    ['id de categoria num link de produto', 'PRODUTO' as const, 'c-Mercearia'],
  ])('Dado %s, então só tipo e disponivel false', (_nome, tipo, itemId) =>
    expect(montarLink({ tipo, itemId }, vigentes)).toEqual({ tipo, disponivel: false }),
  );
});
