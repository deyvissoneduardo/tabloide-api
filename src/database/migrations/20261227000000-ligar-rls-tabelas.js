'use strict';

/**
 * RLS em todas as tabelas de `public`: anon e authenticated (PostgREST do Supabase) não leem nem
 * gravam nada; os outros roles seguem valendo só pelos GRANTs. O isolamento entre lojistas continua
 * no ORM (ADR 0001).
 *
 * Dono da tabela e role com BYPASSRLS (como o postgres do Supabase) não passam pelo RLS: para eles as
 * políticas não mudam nada. Elas existem para a API com role próprio (tabloide_api, em produção), que
 * com RLS e sem políticas não lê nem grava.
 *
 * Duas políticas por tabela, sem citar o nome do role da API, que muda por ambiente:
 * - acesso_por_grant: libera as linhas para quem tiver GRANT;
 * - bloqueio_postgrest: RESTRICTIVE, nega tudo a anon e authenticated, mesmo com GRANT.
 * Uma política única com current_user no USING impediria o índice de lojistas.email (citext).
 *
 * sequelize_meta fica sem políticas: só o dono, que roda as migrations, a usa.
 *
 * Antes de alterar qualquer coisa, aborta nos dois casos em que ligar o RLS poderia bloquear a API: um
 * role de login que herda de anon ou authenticated, ou uma política RESTRICTIVE criada à mão.
 *
 * Só expande: o código anterior funciona igual. Tudo num comando só: se falhar, nada muda.
 * Tabela nova precisa do mesmo bloco (rls.int-spec.ts falha sem ele).
 *
 * ATENÇÃO, down: quatro tabelas voltam a RLS sem políticas, que bloqueia a API se o role dela não for o
 * dono nem tiver BYPASSRLS. As outras, inclusive lojistas, ficam sem RLS: não rode com public exposto no
 * PostgREST.
 */
const COM_RLS_ANTES = ['acessos_filial', 'links_itens', 'logs_erro', 'registros_acesso_painel'];
const SEM_RLS_ANTES = [
  'auditoria_alteracoes',
  'categorias',
  'filiais',
  'filial_enderecos',
  'lojista_ativacoes',
  'lojista_limites',
  'lojistas',
  'panfletos',
  'produtos',
];
const TABELAS = [...COM_RLS_ANTES, ...SEM_RLS_ANTES];

const SQL_TRAVA = `
      DO $$
      DECLARE
        achados text;
      BEGIN
        SELECT string_agg(rolname, ', ') INTO achados FROM pg_roles
         WHERE rolcanlogin AND NOT rolbypassrls AND NOT rolsuper
           AND (pg_has_role(oid, 'anon', 'USAGE') OR pg_has_role(oid, 'authenticated', 'USAGE'));
        IF achados IS NOT NULL THEN
          RAISE EXCEPTION 'RLS não ligado: role de login herda de anon ou authenticated: %', achados;
        END IF;

        SELECT string_agg(tablename || '.' || policyname, ', ') INTO achados FROM pg_policies
         WHERE schemaname = 'public' AND permissive = 'RESTRICTIVE'
           AND tablename IN (${TABELAS.map((tabela) => `'${tabela}'`).join(', ')});
        IF achados IS NOT NULL THEN
          RAISE EXCEPTION 'RLS não ligado: já existe política RESTRICTIVE: %', achados;
        END IF;
      END $$;`;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // As políticas vêm antes do ENABLE; a transação implícita publica tudo junto.
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';
      ${SQL_TRAVA}
      ${TABELAS.map(
        (tabela) => `
      CREATE POLICY acesso_por_grant ON public.${tabela}
        FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
      CREATE POLICY bloqueio_postgrest ON public.${tabela}
        AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
      ALTER TABLE public.${tabela} ENABLE ROW LEVEL SECURITY;`,
      ).join('\n')}

      ALTER TABLE public.sequelize_meta ENABLE ROW LEVEL SECURITY;
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      SET LOCAL lock_timeout = '5s';

      ALTER TABLE public.sequelize_meta DISABLE ROW LEVEL SECURITY;
      ${SEM_RLS_ANTES.map((tabela) => `ALTER TABLE public.${tabela} DISABLE ROW LEVEL SECURITY;`).join('\n      ')}
      ${TABELAS.map(
        (tabela) => `
      DROP POLICY bloqueio_postgrest ON public.${tabela};
      DROP POLICY acesso_por_grant ON public.${tabela};`,
      ).join('')}
    `);
  },
};
