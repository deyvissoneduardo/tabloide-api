import type { Transaction } from 'sequelize';
import { encerrarBanco, iniciarBanco, TABELAS, type BancoDeTeste } from '../helpers/banco-de-teste';

const MIGRATION = '20261227000000-ligar-rls-tabelas.js';
const TABELA_DE_CONTROLE = 'sequelize_meta';
/** Criadas por outros testes de integração (filiais e tenant-scope); não existem em produção. */
const TABELAS_DE_OUTROS_TESTES = ['itens_teste', 'notas_de_teste'];
/** Já tinham RLS antes: o undo não pode desligar. */
const COM_RLS_ANTES = ['acessos_filial', 'links_itens', 'logs_erro', 'registros_acesso_painel'];
/** Não é dono das tabelas nem tem BYPASSRLS. Criado dentro da transação de cada teste e desfeito com ela. */
const ROLE_DA_API = 'tabloide_rls_teste';

const ID = '018f0000-0000-7000-8000-00000000000';
const INSERTS: Record<string, string> = {
  lojistas: `(id, nome_fantasia, nome_responsavel, email, senha_hash, whatsapp)
    VALUES ('${ID}1', 'M', 'R', 'a@x.com', 'h', '+5511987654321')`,
  lojista_ativacoes: `(lojista_id) VALUES ('${ID}1')`,
  lojista_limites: `(lojista_id, max_filiais) VALUES ('${ID}1', 3)`,
  filiais: `(id, tenant_id, nome, codigo_publico) VALUES ('${ID}2', '${ID}1', 'F', 'abcd2345')`,
  filial_enderecos: `(filial_id, tenant_id, cep, logradouro, numero, bairro, cidade, uf)
    VALUES ('${ID}2', '${ID}1', '01001000', 'Rua', '1', 'Centro', 'São Paulo', 'SP')`,
  categorias: `(id, tenant_id, filial_id, nome, nome_normalizado)
    VALUES ('${ID}3', '${ID}1', '${ID}2', 'C', 'c')`,
  produtos: `(id, tenant_id, filial_id, categoria_id, nome, nome_normalizado, preco_promocional_centavos, data_inicio)
    VALUES ('${ID}4', '${ID}1', '${ID}2', '${ID}3', 'P', 'p', 100, '2026-12-22')`,
  panfletos: `(id, tenant_id, filial_id, imagem_path, imagem_largura, imagem_altura, data_inicio)
    VALUES ('${ID}5', '${ID}1', '${ID}2', 'x.webp', 1, 1, '2026-12-22')`,
  links_itens: `(codigo, tenant_id, filial_id, produto_id) VALUES ('w4Tn9cHb', '${ID}1', '${ID}2', '${ID}4')`,
  acessos_filial: `(tenant_id, filial_id, data, hora, quantidade) VALUES ('${ID}1', '${ID}2', '2026-12-22', 9, 1)`,
  registros_acesso_painel: `(id, tenant_id, metodo, rota, ocorrido_em)
    VALUES ('${ID}6', '${ID}1', 'GET', '/v1', now())`,
  auditoria_alteracoes: `(id, tenant_id, entidade, entidade_id, campo, alterado_em)
    VALUES ('${ID}7', '${ID}1', 'FILIAL', '${ID}2', 'nome', now())`,
  logs_erro: `(id, ocorrido_em, mensagem) VALUES ('${ID}8', now(), 'falhou')`,
};
/** Filhos antes dos pais. auditoria_alteracoes fica fora: o trigger só permite inserção. */
const TABELAS_EDITAVEIS = Object.keys(INSERTS)
  .reverse()
  .filter((tabela) => tabela !== 'auditoria_alteracoes');

describe('Funcionalidade: RLS em todas as tabelas de public', () => {
  let banco: BancoDeTeste;
  let transaction: Transaction;

  const sql = async (q: string) => (await banco.sequelize.query(q, { transaction }))[0] as unknown[];
  const contar = async (q: string) => Number(((await sql(q)) as { n: string }[])[0]!.n);
  const linhasAfetadas = (comando: string) =>
    contar(`WITH afetadas AS (${comando} RETURNING 1) SELECT count(*) AS n FROM afetadas`);
  const inserirTudo = async () => {
    for (const [tabela, valores] of Object.entries(INSERTS)) await sql(`INSERT INTO ${tabela} ${valores}`);
  };
  /** O erro aborta a transação: o savepoint deixa o teste seguir para a próxima tabela. */
  const erroDe = async (comando: string) => {
    await sql('SAVEPOINT tentativa');
    const erro = await sql(comando).then(
      () => null,
      (e: { parent: { code: string; message: string } }) => e.parent,
    );
    await sql('ROLLBACK TO SAVEPOINT tentativa');
    return erro;
  };
  const semRls = async () =>
    (
      (await sql(`SELECT relname FROM pg_class
                  WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p') AND NOT relrowsecurity
                  ORDER BY relname`)) as { relname: string }[]
    )
      .map((t) => t.relname)
      .filter((nome) => !TABELAS_DE_OUTROS_TESTES.includes(nome));

  beforeAll(async () => {
    banco = await iniciarBanco();
  });
  beforeEach(async () => {
    transaction = await banco.sequelize.transaction();
  });
  // nada é gravado: linhas, grants e o role temporário somem com a transação
  afterEach(() => transaction.rollback());
  afterAll(() => encerrarBanco(banco));

  describe('Cenário: catálogo', () => {
    it('Então nenhuma tabela de public fica sem RLS', async () => {
      expect(await semRls()).toEqual([]);
    });

    it('E toda tabela, menos a de controle das migrations, tem as duas políticas', async () => {
      const politicas = (await sql(`
        SELECT c.relname AS tabela, array_agg(p.policyname::text ORDER BY p.policyname) AS nomes
        FROM pg_class c LEFT JOIN pg_policies p ON p.schemaname = 'public' AND p.tablename = c.relname
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
        GROUP BY c.relname`)) as { tabela: string; nomes: string[] }[];
      const incompletas = politicas.filter(
        ({ tabela, nomes }) =>
          ![TABELA_DE_CONTROLE, ...TABELAS_DE_OUTROS_TESTES].includes(tabela) &&
          nomes.join() !== 'acesso_por_grant,bloqueio_postgrest',
      );
      expect(incompletas).toEqual([]);
      expect(Object.keys(INSERTS).sort()).toEqual([...TABELAS].sort());
    });
  });

  describe('Cenário: role da API que não é dono nem tem BYPASSRLS', () => {
    beforeEach(async () => {
      await sql(`
        CREATE ROLE ${ROLE_DA_API} NOLOGIN NOBYPASSRLS;
        GRANT ${ROLE_DA_API} TO CURRENT_USER WITH SET TRUE;
        GRANT USAGE ON SCHEMA public TO ${ROLE_DA_API};
        GRANT SELECT, INSERT, UPDATE, DELETE ON ${TABELAS.join(', ')} TO ${ROLE_DA_API};
        SET LOCAL ROLE ${ROLE_DA_API};`);
    });

    it('Então insere e lê em todas as tabelas, e altera e apaga onde a regra permite', async () => {
      await inserirTudo();
      for (const tabela of TABELAS) {
        expect([tabela, await contar(`SELECT count(*) AS n FROM ${tabela}`)]).toEqual([tabela, 1]);
      }
      for (const tabela of TABELAS_EDITAVEIS) {
        const coluna = INSERTS[tabela]!.match(/\((\w+)/)![1];
        const alteradas = await linhasAfetadas(`UPDATE ${tabela} SET ${coluna} = ${coluna}`);
        expect([tabela, alteradas]).toEqual([tabela, 1]);
      }
      // a linha de auditoria, que não se apaga, segura a filial e o lojista pela FK
      for (const tabela of TABELAS_EDITAVEIS.filter((t) => !['filiais', 'lojistas'].includes(t))) {
        expect([tabela, await linhasAfetadas(`DELETE FROM ${tabela}`)]).toEqual([tabela, 1]);
      }
    });

    it('E o INSERT ... ON CONFLICT de links_itens religa o link existente', async () => {
      await inserirTudo();
      await sql('UPDATE links_itens SET ativo = false');
      await sql(`
        INSERT INTO links_itens (codigo, tenant_id, filial_id, produto_id)
        VALUES ('w4Tn9cHc', '${ID}1', '${ID}2', '${ID}4')
        ON CONFLICT (produto_id) DO UPDATE SET ativo = true
        WHERE links_itens.tenant_id = '${ID}1' AND NOT links_itens.ativo`);
      expect(await sql('SELECT codigo, ativo FROM links_itens')).toEqual([
        { codigo: 'w4Tn9cHb', ativo: true },
      ]);
    });

    it('E sem GRANT continua sem acesso: a política não concede privilégio', async () => {
      await sql(`RESET ROLE; REVOKE ALL ON logs_erro FROM ${ROLE_DA_API}; SET LOCAL ROLE ${ROLE_DA_API};`);
      expect(await erroDe('SELECT 1 FROM logs_erro')).toMatchObject({
        code: '42501',
        message: expect.stringContaining('permission denied'),
      });
    });
  });

  describe.each(['anon', 'authenticated'])('Cenário: role %s do PostgREST, mesmo com GRANT', (role) => {
    it('Então não lê, não altera, não apaga e não insere em nenhuma tabela', async () => {
      await inserirTudo();
      const tabelas = [...TABELAS, TABELA_DE_CONTROLE];
      await sql(`
        GRANT USAGE ON SCHEMA public TO ${role};
        GRANT SELECT, INSERT, UPDATE, DELETE ON ${tabelas.join(', ')} TO ${role};
        SET LOCAL ROLE ${role};`);

      for (const tabela of tabelas) {
        expect([tabela, await contar(`SELECT count(*) AS n FROM ${tabela}`)]).toEqual([tabela, 0]);
        expect([tabela, await linhasAfetadas(`DELETE FROM ${tabela}`)]).toEqual([tabela, 0]);
        const valores = INSERTS[tabela] ?? `(name) VALUES ('x.js')`;
        const coluna = valores.match(/\((\w+)/)![1];
        const alteradas = await linhasAfetadas(`UPDATE ${tabela} SET ${coluna} = ${coluna}`);
        expect([tabela, alteradas]).toEqual([tabela, 0]);
        expect([tabela, await erroDe(`INSERT INTO ${tabela} ${valores}`)]).toEqual([
          tabela,
          expect.objectContaining({
            code: '42501',
            message: expect.stringContaining('row-level security policy'),
          }),
        ]);
      }
    });
  });

  describe('Cenário: a migration aborta antes de alterar quando poderia bloquear a API', () => {
    /** Roda a migration dentro da transação do teste, para desfazer tudo no fim. */
    const rodar = async (sentido: 'up' | 'down') => {
      const { default: migration } = await import(`../../src/database/migrations/${MIGRATION}`);
      await migration[sentido]({ sequelize: { query: sql } });
    };
    const nadaMudou = async () =>
      expect(await semRls()).toHaveLength(TABELAS.length + 1 - COM_RLS_ANTES.length);

    it.each([
      [
        'role de login que herda de authenticated',
        `CREATE ROLE ${ROLE_DA_API} LOGIN NOBYPASSRLS IN ROLE authenticated`,
        `herda de anon ou authenticated: ${ROLE_DA_API}`,
      ],
      [
        'política RESTRICTIVE criada à mão',
        'CREATE POLICY manual ON logs_erro AS RESTRICTIVE USING (false)',
        'já existe política RESTRICTIVE: logs_erro.manual',
      ],
    ])('Dado %s, então falha e, desfeita a transação, o RLS fica como antes', async (_caso, preparo, mensagem) => {
      await rodar('down');
      await sql(preparo);
      await sql('SAVEPOINT antes');
      await expect(rodar('up')).rejects.toThrow(mensagem);
      await sql('ROLLBACK TO SAVEPOINT antes');
      await nadaMudou();
    });

    it('E, com o RLS desligado à mão em logs_erro e links_itens, religa nas duas', async () => {
      await rodar('down');
      await sql(`ALTER TABLE logs_erro DISABLE ROW LEVEL SECURITY;
                 ALTER TABLE links_itens DISABLE ROW LEVEL SECURITY;`);
      await rodar('up');
      expect(await semRls()).toEqual([]);
    });
  });

  describe('Cenário: reverte e reaplica', () => {
    // fora da transação do teste: a migration usa a própria conexão
    beforeEach(() => transaction.rollback());
    afterEach(async () => {
      await banco.migrador.up();
      transaction = await banco.sequelize.transaction();
    });

    it('Então o undo mantém o RLS que já existia, tira as políticas, e o up de novo funciona', async () => {
      const catalogo = async (q: string) => (await banco.sequelize.query(q))[0];
      const comRls = `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
                      AND relkind = 'r' AND relrowsecurity ORDER BY relname`;
      await banco.migrador.down({ to: MIGRATION });
      expect(await catalogo(comRls)).toEqual(COM_RLS_ANTES.map((relname) => ({ relname })));
      expect(await catalogo(`SELECT 1 FROM pg_policies WHERE schemaname = 'public'`)).toEqual([]);

      await expect(banco.migrador.up()).resolves.toEqual([expect.objectContaining({ name: MIGRATION })]);
      expect(await catalogo(comRls)).toHaveLength(TABELAS.length + 1);
    });
  });
});
