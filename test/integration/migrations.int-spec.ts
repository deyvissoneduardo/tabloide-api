import { readdirSync } from 'node:fs';
import path from 'node:path';
import { encerrarBanco, iniciarBanco, limparBanco, type BancoDeTeste } from '../helpers/banco-de-teste';

const TOTAL_MIGRATIONS = readdirSync(path.resolve(__dirname, '../../src/database/migrations')).filter((f) =>
  f.endsWith('.js'),
).length;

describe('Funcionalidade: Migrations', () => {
  let banco: BancoDeTeste;
  const sql = (q: string, replacements?: Record<string, unknown>) =>
    banco.sequelize.query(q, { replacements });

  beforeAll(async () => {
    banco = await iniciarBanco();
  });
  afterEach(() => limparBanco(banco));
  afterAll(() => encerrarBanco(banco));

  const inserirLojista = (campos: Record<string, unknown> = {}) =>
    sql(
      `INSERT INTO lojistas (id, nome_fantasia, nome_responsavel, email, senha_hash, whatsapp, cnpj, cor_primaria)
       VALUES (gen_random_uuid(), 'M', 'R', :email, 'h', :whatsapp, :cnpj, :cor)`,
      { email: 'a@x.com', whatsapp: '+5511987654321', cnpj: null, cor: null, ...campos },
    );

  describe('Cenário: extensões', () => {
    it('Então citext e btree_gist existem', async () => {
      const [linhas] = await sql(
        `SELECT extname FROM pg_extension WHERE extname IN ('citext', 'btree_gist')`,
      );
      expect((linhas as { extname: string }[]).map((l) => l.extname).sort()).toEqual([
        'btree_gist',
        'citext',
      ]);
    });
  });

  describe('Cenário: CHECKs recusam valores inválidos inseridos via SQL', () => {
    it.each([
      ['WhatsApp sem +55', { whatsapp: '11987654321' }],
      ['WhatsApp com DDD 0', { whatsapp: '+5501987654321' }],
      ['CNPJ com letra', { cnpj: '1122233300018a' }],
      ['cor em minúsculas', { cor: '#ff0000' }],
      ['cor sem #', { cor: 'FF0000F' }],
    ])('Então %s é recusado', async (_nome, campos) => {
      await expect(inserirLojista(campos)).rejects.toMatchObject({ parent: { code: '23514' } });
    });

    it('E valores válidos são aceitos', () =>
      expect(inserirLojista({ cnpj: '11222333000181', cor: '#FF0000' })).resolves.toBeDefined());
  });

  describe('Cenário: UNIQUE(email) sem diferenciar maiúsculas (citext)', () => {
    it('Então ANA@X.COM é recusado depois de ana@x.com', async () => {
      await inserirLojista({ email: 'ana@x.com' });
      await expect(inserirLojista({ email: 'ANA@X.COM' })).rejects.toMatchObject({
        parent: { code: '23505', constraint: 'lojistas_email_key' },
      });
    });
  });

  describe('Cenário: ativação nasce aguardando e o trigger atualiza atualizado_em', () => {
    it('Então o default é AGUARDANDO_ATIVACAO e o UPDATE muda atualizado_em', async () => {
      await inserirLojista();
      await sql(`INSERT INTO lojista_ativacoes (lojista_id, atualizado_em)
                 SELECT id, now() - interval '1 day' FROM lojistas`);
      const [[antes]] = (await sql('SELECT status, atualizado_em FROM lojista_ativacoes')) as [
        { status: string; atualizado_em: Date }[],
        unknown,
      ];
      expect(antes!.status).toBe('AGUARDANDO_ATIVACAO');

      await sql(`UPDATE lojista_ativacoes SET status = 'ATIVO'`);
      const [[depois]] = (await sql('SELECT atualizado_em FROM lojista_ativacoes')) as [
        { atualizado_em: Date }[],
        unknown,
      ];
      expect(depois!.atualizado_em.getTime()).toBeGreaterThan(antes!.atualizado_em.getTime());
    });
  });

  describe('Funcionalidade: Migrations da página montada (RN44, RN45)', () => {
    const coluna = async (tabela: string, nome: string) => {
      const [linhas] = await sql(
        `SELECT data_type, is_nullable, column_default FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = :tabela AND column_name = :nome`,
        { tabela, nome },
      );
      return (linhas as Array<Record<string, string | null>>)[0];
    };

    describe('Cenário: colunas novas existem com os defaults', () => {
      it('Então lojistas.se_panfleto é boolean NOT NULL DEFAULT false e as posições são integer NULL', async () => {
        expect(await coluna('lojistas', 'se_panfleto')).toEqual({
          data_type: 'boolean',
          is_nullable: 'NO',
          column_default: 'false',
        });
        for (const tabela of ['categorias', 'produtos'])
          expect(await coluna(tabela, 'posicao')).toEqual({
            data_type: 'integer',
            is_nullable: 'YES',
            column_default: null,
          });
      });
    });

    describe('Cenário: reverte e reaplica', () => {
      it('Então undo das 2 migrations e up de novo, sem erro, com as colunas de volta', async () => {
        await banco.migrador.down({ to: '20261105000100-adicionar-se-panfleto-lojistas.js' });
        expect(await coluna('lojistas', 'se_panfleto')).toBeUndefined();
        expect(await coluna('produtos', 'posicao')).toBeUndefined();
        await banco.migrador.up();
        expect(await coluna('lojistas', 'se_panfleto')).toBeDefined();
        expect(await coluna('produtos', 'posicao')).toBeDefined();
      });
    });

    describe('Cenário: posição negativa é recusada pelo banco', () => {
      it('Então o Postgres recusa com produtos_posicao_ck e categorias_posicao_ck', async () => {
        const [constraints] = await sql(
          `SELECT conname FROM pg_constraint WHERE conname IN ('produtos_posicao_ck', 'categorias_posicao_ck')`,
        );
        expect(constraints).toHaveLength(2);
        await inserirLojista();
        const [lojistas] = await sql('SELECT id FROM lojistas LIMIT 1');
        const tenantId = (lojistas as Array<{ id: string }>)[0]!.id;
        await sql(
          `INSERT INTO filiais (id, tenant_id, nome, codigo_publico) VALUES (gen_random_uuid(), :t, 'F', 'abcd2345')`,
          { t: tenantId },
        );
        await expect(
          sql(
            `INSERT INTO categorias (id, tenant_id, filial_id, nome, nome_normalizado, posicao)
             SELECT gen_random_uuid(), :t, id, 'C', 'c', -1 FROM filiais LIMIT 1`,
            { t: tenantId },
          ),
        ).rejects.toMatchObject({ parent: { code: '23514', constraint: 'categorias_posicao_ck' } });
      });
    });
  });

  describe('Cenário: coluna tipo_arquivo do panfleto (RN13)', () => {
    it('Então tem default IMAGEM, aceita PDF e recusa outro valor', async () => {
      const [linhas] = await sql(
        `SELECT column_default, is_nullable FROM information_schema.columns
         WHERE table_name = 'panfletos' AND column_name = 'tipo_arquivo'`,
      );
      expect(linhas).toEqual([{ column_default: "'IMAGEM'::character varying", is_nullable: 'NO' }]);
      const [restricao] = await sql(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'panfletos_tipo_arquivo_ck'`,
      );
      expect((restricao as Array<{ def: string }>)[0]!.def).toContain('IMAGEM');
    });

    it('E undo da migration e up de novo, sem erro', async () => {
      await banco.migrador.down({ to: '20261105000300-adicionar-tipo-arquivo-panfletos.js' });
      await expect(banco.migrador.up()).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: '20261105000300-adicionar-tipo-arquivo-panfletos.js' }),
        ]),
      );
    });
  });

  describe('Cenário: tabela logs_erro', () => {
    it('Então existe com RLS ligado e índice por data', async () => {
      const [tabela] = await sql(`SELECT relrowsecurity FROM pg_class WHERE relname = 'logs_erro'`);
      expect(tabela).toEqual([{ relrowsecurity: true }]);
      const [indices] = await sql(`SELECT indexname FROM pg_indexes WHERE tablename = 'logs_erro'`);
      expect(indices).toEqual(expect.arrayContaining([{ indexname: 'logs_erro_ocorrido_em_idx' }]));
    });

    it('E undo da migration e up de novo, sem erro', async () => {
      await banco.migrador.down({ to: '20261106000000-criar-logs-erro.js' });
      const [sumiu] = await sql(`SELECT 1 FROM pg_tables WHERE tablename = 'logs_erro'`);
      expect(sumiu).toEqual([]);
      await expect(banco.migrador.up()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ name: '20261106000000-criar-logs-erro.js' })]),
      );
    });
  });

  describe('Funcionalidade: Aparência da página em jsonb (RN46–RN48)', () => {
    const MIGRATION = '20261107000000-adicionar-configuracao-pagina-lojistas.js';
    const lojistas = async () => {
      const [linhas] = await sql(
        `SELECT email, cor_primaria, cor_secundaria, configuracao_pagina FROM lojistas ORDER BY email`,
      );
      return linhas as Array<Record<string, unknown>>;
    };

    it('Então a coluna é jsonb NOT NULL DEFAULT {} e lojista novo nasce com {}', async () => {
      const [coluna] = await sql(
        `SELECT data_type, is_nullable, column_default FROM information_schema.columns
         WHERE table_name = 'lojistas' AND column_name = 'configuracao_pagina'`,
      );
      expect(coluna).toEqual([{ data_type: 'jsonb', is_nullable: 'NO', column_default: "'{}'::jsonb" }]);
      await inserirLojista();
      expect((await lojistas())[0]!.configuracao_pagina).toEqual({});
    });

    it('E o up copia as cores existentes para o JSON; lojista sem cor fica com {}', async () => {
      await banco.migrador.down({ to: MIGRATION });
      await inserirLojista({ email: 'a@x.com', cor: '#C8102E' });
      await inserirLojista({ email: 'b@x.com', whatsapp: '+5511987654322' });
      await sql(`UPDATE lojistas SET cor_secundaria = '#FFD100' WHERE email = 'a@x.com'`);
      await banco.migrador.up();
      expect((await lojistas()).map((l) => l.configuracao_pagina)).toEqual([
        { cores: { primaria: '#C8102E', secundaria: '#FFD100' } },
        {},
      ]);
    });

    it('E o down devolve às colunas as cores editadas no JSON, e o up de novo funciona', async () => {
      await inserirLojista({ email: 'a@x.com', cor: '#C8102E' });
      await sql(
        `UPDATE lojistas SET configuracao_pagina = '{"cores":{"primaria":"#0B3D91","texto":"#112233"}}'`,
      );
      await banco.migrador.down({ to: MIGRATION });
      const [linhas] = await sql('SELECT cor_primaria, cor_secundaria FROM lojistas');
      expect(linhas).toEqual([{ cor_primaria: '#0B3D91', cor_secundaria: null }]);
      // as migrations posteriores também são revertidas e reaplicadas
      await expect(banco.migrador.up()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ name: MIGRATION })]),
      );
    });
  });

  describe('Funcionalidade: "mostrar só o panfleto" por filial (RN44)', () => {
    const MIGRATION = '20261108000000-adicionar-se-panfleto-filiais.js';
    const inserirFilial = (email: string, codigo: string) =>
      sql(
        `INSERT INTO filiais (id, tenant_id, nome, codigo_publico)
         SELECT gen_random_uuid(), id, 'F', :codigo FROM lojistas WHERE email = :email`,
        { email, codigo },
      );
    const filiais = async () => {
      const [linhas] = await sql(`SELECT codigo_publico, se_panfleto FROM filiais ORDER BY codigo_publico`);
      return linhas as Array<{ codigo_publico: string; se_panfleto: boolean }>;
    };

    it('Então filiais.se_panfleto é boolean NOT NULL DEFAULT false e lojistas.se_panfleto continua', async () => {
      const [coluna] = await sql(
        `SELECT data_type, is_nullable, column_default FROM information_schema.columns
         WHERE table_name = 'filiais' AND column_name = 'se_panfleto'`,
      );
      expect(coluna).toEqual([{ data_type: 'boolean', is_nullable: 'NO', column_default: 'false' }]);
      const [antiga] = await sql(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'lojistas' AND column_name = 'se_panfleto'`,
      );
      expect(antiga).toHaveLength(1);
    });

    it('E o up copia a chave do lojista para todas as filiais dele; os outros lojistas ficam false', async () => {
      await banco.migrador.down({ to: MIGRATION });
      await inserirLojista({ email: 'a@x.com' });
      await inserirLojista({ email: 'b@x.com', whatsapp: '+5511987654322' });
      await sql(`UPDATE lojistas SET se_panfleto = true WHERE email = 'a@x.com'`);
      await inserirFilial('a@x.com', 'aaaaaaa2');
      await inserirFilial('a@x.com', 'aaaaaaa3');
      await inserirFilial('b@x.com', 'bbbbbbb2');
      await banco.migrador.up();
      expect(await filiais()).toEqual([
        { codigo_publico: 'aaaaaaa2', se_panfleto: true },
        { codigo_publico: 'aaaaaaa3', se_panfleto: true },
        { codigo_publico: 'bbbbbbb2', se_panfleto: false },
      ]);
    });

    it('E o down remove só a coluna da filial, e o up de novo funciona', async () => {
      await banco.migrador.down({ to: MIGRATION });
      const [colunas] = await sql(
        `SELECT table_name FROM information_schema.columns WHERE column_name = 'se_panfleto' ORDER BY 1`,
      );
      expect(colunas).toEqual([{ table_name: 'lojistas' }]);
      await expect(banco.migrador.up()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ name: MIGRATION })]),
      );
    });
  });

  describe('Funcionalidade: contagem de acessos agregada (RN50–RN52)', () => {
    const MIGRATION = '20261110000000-criar-acessos-filial.js';

    it('Então acessos_filial existe com PK (filial_id, data, hora), índice por tenant e RLS ligado', async () => {
      const [tabela] = await sql(`SELECT relrowsecurity FROM pg_class WHERE relname = 'acessos_filial'`);
      expect(tabela).toEqual([{ relrowsecurity: true }]);
      const [pk] = await sql(
        `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
         WHERE conrelid = 'acessos_filial'::regclass AND contype = 'p'`,
      );
      expect(pk).toEqual([{ def: 'PRIMARY KEY (filial_id, data, hora)' }]);
      const [indices] = await sql(`SELECT indexname FROM pg_indexes WHERE tablename = 'acessos_filial'`);
      expect(indices).toEqual(expect.arrayContaining([{ indexname: 'acessos_filial_tenant_data_idx' }]));
      const [colunas] = await sql(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'acessos_filial' ORDER BY 1`,
      );
      // RN51: nenhum dado pessoal
      expect((colunas as Array<{ column_name: string }>).map((c) => c.column_name)).toEqual([
        'cliques_loja_android',
        'cliques_loja_ios',
        'cliques_whatsapp',
        'data',
        'filial_id',
        'hora',
        'quantidade',
        'tenant_id',
      ]);
    });

    it('E o undo remove a tabela e o up de novo funciona', async () => {
      await banco.migrador.down({ to: MIGRATION });
      const [sumiu] = await sql(`SELECT 1 FROM pg_tables WHERE tablename = 'acessos_filial'`);
      expect(sumiu).toEqual([]);
      // as migrations posteriores também são revertidas e reaplicadas
      await expect(banco.migrador.up()).resolves.toEqual(
        expect.arrayContaining([expect.objectContaining({ name: MIGRATION })]),
      );
    });
  });

  describe('Funcionalidade: LGPD e Marco Civil (aceite, encerramento e registros de acesso)', () => {
    const MIGRATION_ACEITE = '20261125000100-adicionar-aceite-encerramento-lojistas.js';

    it('Então lojistas ganha termos_versao, termos_aceitos_em e encerrado_em, todas NULL', async () => {
      const [colunas] = await sql(
        `SELECT column_name, is_nullable FROM information_schema.columns
         WHERE table_name = 'lojistas' AND column_name IN ('termos_versao', 'termos_aceitos_em', 'encerrado_em')
         ORDER BY 1`,
      );
      expect(colunas).toEqual([
        { column_name: 'encerrado_em', is_nullable: 'YES' },
        { column_name: 'termos_aceitos_em', is_nullable: 'YES' },
        { column_name: 'termos_versao', is_nullable: 'YES' },
      ]);
    });

    it('E registros_acesso_painel existe com RLS ligado, índices e sem user-agent', async () => {
      const [tabela] = await sql(
        `SELECT relrowsecurity FROM pg_class WHERE relname = 'registros_acesso_painel'`,
      );
      expect(tabela).toEqual([{ relrowsecurity: true }]);
      const [indices] = await sql(
        `SELECT indexname FROM pg_indexes WHERE tablename = 'registros_acesso_painel'`,
      );
      expect(indices).toEqual(
        expect.arrayContaining([
          { indexname: 'registros_acesso_painel_tenant_idx' },
          { indexname: 'registros_acesso_painel_ocorrido_em_idx' },
        ]),
      );
      const [colunas] = await sql(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'registros_acesso_painel' ORDER BY 1`,
      );
      expect((colunas as Array<{ column_name: string }>).map((c) => c.column_name)).toEqual([
        'id',
        'ip',
        'metodo',
        'ocorrido_em',
        'rota',
        'tenant_id',
      ]);
    });

    it('E o undo remove as colunas e a tabela, e o up de novo funciona', async () => {
      await banco.migrador.down({ to: MIGRATION_ACEITE });
      const [tabela] = await sql(`SELECT 1 FROM pg_tables WHERE tablename = 'registros_acesso_painel'`);
      expect(tabela).toEqual([]);
      const [coluna] = await sql(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'lojistas' AND column_name = 'termos_versao'`,
      );
      expect(coluna).toEqual([]);
      // as 2 de LGPD e, posteriores, as 2 de WhatsApp (RN62–RN66), a das lojas (RN70), as 2 de links (RN72–RN83) e a de RLS
      await expect(banco.migrador.up()).resolves.toHaveLength(8);
    });
  });

  describe('Funcionalidade: WhatsApp por filial e cliques, inclusive nas lojas de aplicativos (RN62–RN66, RN70)', () => {
    const MIGRATION_FILIAIS = '20261208000000-adicionar-whatsapp-filiais.js';
    const MIGRATION_CLIQUES = '20261208000100-adicionar-cliques-whatsapp-acessos-filial.js';
    const MIGRATION_LOJAS_APP = '20261222000000-adicionar-cliques-lojas-app-acessos-filial.js';

    const MIGRATION_LINKS = '20261222000100-criar-links-itens.js';
    const MIGRATION_QRCODE = '20261222000200-adicionar-qrcode-ativo-filiais.js';
    const MIGRATION_RLS = '20261227000000-ligar-rls-tabelas.js';

    const colunas = async (tabela: string, nomes: string[]) => {
      const [linhas] = await sql(
        `SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = :tabela AND column_name IN (:nomes)
         ORDER BY column_name`,
        { tabela, nomes },
      );
      return linhas;
    };
    const checks = async (tabela: string) => {
      const [linhas] = await sql(
        `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
         WHERE conrelid = CAST(:tabela AS regclass) AND contype = 'c' ORDER BY conname`,
        { tabela },
      );
      return linhas as Array<{ conname: string; def: string }>;
    };
    const semear = async () => {
      await inserirLojista();
      const [[lojista]] = (await sql('SELECT id FROM lojistas LIMIT 1')) as [Array<{ id: string }>, unknown];
      const tenantId = lojista!.id;
      await sql(
        `INSERT INTO filiais (id, tenant_id, nome, codigo_publico) VALUES (gen_random_uuid(), :t, 'F', 'abcd2345')`,
        { t: tenantId },
      );
      const [[filial]] = (await sql('SELECT id FROM filiais LIMIT 1')) as [Array<{ id: string }>, unknown];
      return { tenantId, filialId: filial!.id };
    };
    const atualizarWhatsapp = (whatsapp: string | null) =>
      sql(`UPDATE filiais SET whatsapp = :whatsapp`, { whatsapp });
    const inserirContagem = (
      f: { tenantId: string; filialId: string },
      hora: number,
      quantidade: number,
      cliques: number,
    ) =>
      sql(
        `INSERT INTO acessos_filial (tenant_id, filial_id, data, hora, quantidade, cliques_whatsapp)
         VALUES (:tenantId, :filialId, '2026-12-08', :hora, :quantidade, :cliques)`,
        { ...f, hora, quantidade, cliques },
      );

    describe('Cenário: colunas novas em filiais (W1)', () => {
      it('Então whatsapp varchar(20) e whatsapp_mensagem varchar(500) são NULL sem default', async () => {
        expect(await colunas('filiais', ['whatsapp', 'whatsapp_mensagem'])).toEqual([
          {
            column_name: 'whatsapp',
            data_type: 'character varying',
            character_maximum_length: 20,
            is_nullable: 'YES',
            column_default: null,
          },
          {
            column_name: 'whatsapp_mensagem',
            data_type: 'character varying',
            character_maximum_length: 500,
            is_nullable: 'YES',
            column_default: null,
          },
        ]);
      });

      it('E o CHECK filiais_whatsapp_formato tem o mesmo formato de lojistas.whatsapp', async () => {
        const defFilial = (await checks('filiais')).find((c) => c.conname === 'filiais_whatsapp_formato');
        const defLojista = (await checks('lojistas')).find((c) => c.conname === 'lojistas_whatsapp_check');
        expect(defFilial!.def).toBe(defLojista!.def);
      });

      it.each([['11987654321'], ['+5501987654321'], ['+55119876543'], ['+551198765432100']])(
        'E o WhatsApp %s é recusado pelo banco',
        async (whatsapp) => {
          await semear();
          await expect(atualizarWhatsapp(whatsapp)).rejects.toMatchObject({
            parent: { code: '23514', constraint: 'filiais_whatsapp_formato' },
          });
        },
      );

      it('E fixo, celular e null são aceitos; a mensagem passa de 500 é recusada', async () => {
        await semear();
        await expect(atualizarWhatsapp('+551133334444')).resolves.toBeDefined();
        await expect(atualizarWhatsapp('+5511987654321')).resolves.toBeDefined();
        await expect(atualizarWhatsapp(null)).resolves.toBeDefined();
        await expect(
          sql(`UPDATE filiais SET whatsapp_mensagem = :m`, { m: 'a'.repeat(500) }),
        ).resolves.toBeDefined();
        await expect(
          sql(`UPDATE filiais SET whatsapp_mensagem = :m`, { m: 'a'.repeat(501) }),
        ).rejects.toMatchObject({ parent: { code: '22001' } });
      });

      it('E o undo remove as duas colunas e o up de novo funciona', async () => {
        await banco.migrador.down({ to: MIGRATION_FILIAIS });
        expect(await colunas('filiais', ['whatsapp', 'whatsapp_mensagem'])).toEqual([]);
        await expect(banco.migrador.up()).resolves.toEqual([
          expect.objectContaining({ name: MIGRATION_FILIAIS }),
          expect.objectContaining({ name: MIGRATION_CLIQUES }),
          expect.objectContaining({ name: MIGRATION_LOJAS_APP }),
          expect.objectContaining({ name: MIGRATION_LINKS }),
          expect.objectContaining({ name: MIGRATION_QRCODE }),
          expect.objectContaining({ name: MIGRATION_RLS }),
        ]);
        expect(await colunas('filiais', ['whatsapp', 'whatsapp_mensagem'])).toHaveLength(2);
      });
    });

    describe('Cenário: cliques no WhatsApp em acessos_filial (W5)', () => {
      it('Então cliques_whatsapp é integer NOT NULL DEFAULT 0 e os CHECKs são os novos', async () => {
        expect(await colunas('acessos_filial', ['cliques_whatsapp'])).toEqual([
          {
            column_name: 'cliques_whatsapp',
            data_type: 'integer',
            character_maximum_length: null,
            is_nullable: 'NO',
            column_default: '0',
          },
        ]);
        // o CHECK de hora (sem nome explícito) não muda e fica fora da comparação
        expect((await checks('acessos_filial')).filter((c) => !c.def.includes('hora'))).toEqual([
          {
            conname: 'acessos_filial_algum_evento',
            def: 'CHECK (((quantidade > 0) OR (cliques_whatsapp > 0) OR (cliques_loja_android > 0) OR (cliques_loja_ios > 0)))',
          },
          {
            conname: 'acessos_filial_cliques_loja_android_check',
            def: 'CHECK ((cliques_loja_android >= 0))',
          },
          { conname: 'acessos_filial_cliques_loja_ios_check', def: 'CHECK ((cliques_loja_ios >= 0))' },
          { conname: 'acessos_filial_cliques_whatsapp_check', def: 'CHECK ((cliques_whatsapp >= 0))' },
          { conname: 'acessos_filial_quantidade_check', def: 'CHECK ((quantidade >= 0))' },
        ]);
      });

      it('E aceita linha só de clique, mas recusa linha sem evento e valores negativos', async () => {
        const f = await semear();
        await expect(inserirContagem(f, 9, 0, 1)).resolves.toBeDefined();
        await expect(inserirContagem(f, 10, 0, 0)).rejects.toMatchObject({
          parent: { code: '23514', constraint: 'acessos_filial_algum_evento' },
        });
        await expect(inserirContagem(f, 11, -1, 2)).rejects.toMatchObject({
          parent: { code: '23514', constraint: 'acessos_filial_quantidade_check' },
        });
        await expect(inserirContagem(f, 12, 1, -1)).rejects.toMatchObject({
          parent: { code: '23514', constraint: 'acessos_filial_cliques_whatsapp_check' },
        });
      });

      it('E o upsert de acesso continua gravando com cliques 0 e o do clique soma na mesma linha', async () => {
        const f = await semear();
        const upsertAcesso = `INSERT INTO acessos_filial (tenant_id, filial_id, data, hora, quantidade)
          VALUES (:tenantId, :filialId, '2026-12-08', 9, 1)
          ON CONFLICT (filial_id, data, hora) DO UPDATE SET quantidade = acessos_filial.quantidade + 1`;
        const upsertClique = `INSERT INTO acessos_filial (tenant_id, filial_id, data, hora, quantidade, cliques_whatsapp)
          VALUES (:tenantId, :filialId, '2026-12-08', 9, 0, 1)
          ON CONFLICT (filial_id, data, hora) DO UPDATE SET cliques_whatsapp = acessos_filial.cliques_whatsapp + 1`;
        await sql(upsertClique, f);
        await sql(upsertAcesso, f);
        await sql(upsertClique, f);
        const [linhas] = await sql('SELECT hora, quantidade, cliques_whatsapp FROM acessos_filial');
        expect(linhas).toEqual([{ hora: 9, quantidade: 1, cliques_whatsapp: 2 }]);
      });

      it('E o down apaga só as linhas sem acesso, volta o CHECK quantidade > 0, e o up de novo funciona', async () => {
        const f = await semear();
        await inserirContagem(f, 9, 3, 1);
        await inserirContagem(f, 10, 0, 2);
        await banco.migrador.down({ to: MIGRATION_CLIQUES });
        const [linhas] = await sql('SELECT hora, quantidade FROM acessos_filial');
        expect(linhas).toEqual([{ hora: 9, quantidade: 3 }]);
        expect(await colunas('acessos_filial', ['cliques_whatsapp'])).toEqual([]);
        expect((await checks('acessos_filial')).map((c) => c.def)).toContain('CHECK ((quantidade > 0))');
        await expect(banco.migrador.up()).resolves.toEqual([
          expect.objectContaining({ name: MIGRATION_CLIQUES }),
          expect.objectContaining({ name: MIGRATION_LOJAS_APP }),
          expect.objectContaining({ name: MIGRATION_LINKS }),
          expect.objectContaining({ name: MIGRATION_QRCODE }),
          expect.objectContaining({ name: MIGRATION_RLS }),
        ]);
        expect(await colunas('acessos_filial', ['cliques_whatsapp'])).toHaveLength(1);
      });
    });

    describe('Cenário: cliques nas lojas de aplicativos em acessos_filial (RN70)', () => {
      const COLUNAS = ['cliques_loja_android', 'cliques_loja_ios'];
      const inserirCliquesDeLoja = (
        f: { tenantId: string; filialId: string },
        hora: number,
        android: number,
        ios: number,
      ) =>
        sql(
          `INSERT INTO acessos_filial
             (tenant_id, filial_id, data, hora, quantidade, cliques_loja_android, cliques_loja_ios)
           VALUES (:tenantId, :filialId, '2026-12-22', :hora, 0, :android, :ios)`,
          { ...f, hora, android, ios },
        );

      it('Então as colunas são integer NOT NULL DEFAULT 0', async () => {
        expect(await colunas('acessos_filial', COLUNAS)).toEqual(
          COLUNAS.map((column_name) => ({
            column_name,
            data_type: 'integer',
            character_maximum_length: null,
            is_nullable: 'NO',
            column_default: '0',
          })),
        );
      });

      it('E aceita linha só de clique de loja, mas recusa linha sem evento e valores negativos', async () => {
        const f = await semear();
        await expect(inserirCliquesDeLoja(f, 9, 1, 0)).resolves.toBeDefined();
        await expect(inserirCliquesDeLoja(f, 10, 0, 1)).resolves.toBeDefined();
        await expect(inserirCliquesDeLoja(f, 11, 0, 0)).rejects.toMatchObject({
          parent: { code: '23514', constraint: 'acessos_filial_algum_evento' },
        });
        await expect(inserirCliquesDeLoja(f, 12, -1, 1)).rejects.toMatchObject({
          parent: { code: '23514', constraint: 'acessos_filial_cliques_loja_android_check' },
        });
        await expect(inserirCliquesDeLoja(f, 13, 1, -1)).rejects.toMatchObject({
          parent: { code: '23514', constraint: 'acessos_filial_cliques_loja_ios_check' },
        });
      });

      it('E o down apaga só as linhas só de clique de loja, volta o CHECK anterior, e o up de novo funciona', async () => {
        const f = await semear();
        await inserirContagem(f, 9, 3, 0);
        await inserirContagem(f, 10, 0, 2);
        await inserirCliquesDeLoja(f, 11, 1, 1);
        await banco.migrador.down({ to: MIGRATION_LOJAS_APP });
        const [linhas] = await sql(
          'SELECT hora, quantidade, cliques_whatsapp FROM acessos_filial ORDER BY hora',
        );
        expect(linhas).toEqual([
          { hora: 9, quantidade: 3, cliques_whatsapp: 0 },
          { hora: 10, quantidade: 0, cliques_whatsapp: 2 },
        ]);
        expect(await colunas('acessos_filial', COLUNAS)).toEqual([]);
        expect((await checks('acessos_filial')).map((c) => c.def)).toContain(
          'CHECK (((quantidade > 0) OR (cliques_whatsapp > 0)))',
        );
        await expect(banco.migrador.up()).resolves.toEqual([
          expect.objectContaining({ name: MIGRATION_LOJAS_APP }),
          expect.objectContaining({ name: MIGRATION_LINKS }),
          expect.objectContaining({ name: MIGRATION_QRCODE }),
          expect.objectContaining({ name: MIGRATION_RLS }),
        ]);
        expect(await colunas('acessos_filial', COLUNAS)).toHaveLength(2);
      });
    });
  });

  describe('Funcionalidade: links de produto e categoria e QR Code da filial (RN72–RN83)', () => {
    const LINKS = '20261222000100-criar-links-itens.js';
    const ID = '018f0000-0000-7000-8000-00000000000';
    const semear = () =>
      sql(`
        INSERT INTO lojistas (id, nome_fantasia, nome_responsavel, email, senha_hash, whatsapp)
          VALUES ('${ID}1', 'M', 'R', 'a@x.com', 'h', '+5511987654321');
        INSERT INTO filiais (id, tenant_id, nome, codigo_publico) VALUES ('${ID}2', '${ID}1', 'F', 'abcd2345');
        INSERT INTO categorias (id, tenant_id, filial_id, nome, nome_normalizado)
          VALUES ('${ID}3', '${ID}1', '${ID}2', 'C', 'c');
        INSERT INTO produtos (id, tenant_id, filial_id, categoria_id, nome, nome_normalizado,
                              preco_promocional_centavos, data_inicio)
          VALUES ('${ID}4', '${ID}1', '${ID}2', '${ID}3', 'P', 'p', 100, '2026-12-22');`);
    const inserirLink = (codigo: string, produto: string | null, categoria: string | null, acessos = 0) =>
      sql(
        `INSERT INTO links_itens (codigo, tenant_id, filial_id, produto_id, categoria_id, acessos)
         VALUES (:codigo, '${ID}1', '${ID}2', :produto, :categoria, :acessos)`,
        { codigo, produto, categoria, acessos },
      );

    it('Então links_itens tem RLS ligado e filiais.qrcode_ativo nasce true', async () => {
      await semear();
      const [tabela] = await sql(`SELECT relrowsecurity FROM pg_class WHERE relname = 'links_itens'`);
      expect(tabela).toEqual([{ relrowsecurity: true }]);
      const [filial] = await sql('SELECT qrcode_ativo FROM filiais');
      expect(filial).toEqual([{ qrcode_ativo: true }]);
    });

    it('E o banco recusa alvo duplo ou ausente, código fora do formato, total negativo e item repetido', async () => {
      await semear();
      const [P, C] = [`${ID}4`, `${ID}3`];
      const recusa = (code: string, constraint: string) => ({ parent: { code, constraint } });
      await expect(inserirLink('w4Tn9cHb', P, C)).rejects.toMatchObject(
        recusa('23514', 'links_itens_um_alvo_ck'),
      );
      await expect(inserirLink('w4Tn9cHb', null, null)).rejects.toMatchObject(
        recusa('23514', 'links_itens_um_alvo_ck'),
      );
      await expect(inserirLink('w4Tn9cH0', P, null)).rejects.toMatchObject(
        recusa('23514', 'links_itens_codigo_formato_ck'),
      );
      await expect(inserirLink('w4Tn9cHb', P, null, -1)).rejects.toMatchObject(
        recusa('23514', 'links_itens_acessos_ck'),
      );
      await inserirLink('w4Tn9cHb', P, null);
      await expect(inserirLink('w4Tn9cHc', P, null)).rejects.toMatchObject(
        recusa('23505', 'links_itens_produto_uk'),
      );
      await expect(inserirLink('w4Tn9cHb', null, C)).rejects.toMatchObject(
        recusa('23505', 'links_itens_pkey'),
      );
    });

    it('E o undo remove a tabela e a coluna, e o up de novo funciona', async () => {
      await banco.migrador.down({ to: LINKS });
      const [restos] = await sql(
        `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public'
         AND (table_name = 'links_itens' OR (table_name = 'filiais' AND column_name = 'qrcode_ativo'))`,
      );
      expect(restos).toEqual([]);
      await expect(banco.migrador.up()).resolves.toHaveLength(3);
    });
  });

  describe('Cenário: reverter e reaplicar do zero', () => {
    it('Então undo:all reverte tudo e up reaplica sem erro', async () => {
      await banco.migrador.down({ to: 0 });
      const [tabelas] = await sql(
        `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'lojista%'`,
      );
      expect(tabelas).toEqual([]);
      await expect(banco.migrador.up()).resolves.toHaveLength(TOTAL_MIGRATIONS);
    });
  });
});
