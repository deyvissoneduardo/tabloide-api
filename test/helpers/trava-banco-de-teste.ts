/**
 * Travas puras do banco de testes de integração (SEC-3). Os testes fazem TRUNCATE em todas as
 * tabelas e rodam migrations para cima e para baixo; um engano de URL apaga dev ou produção.
 *
 * 1ª camada (lista de permissão): o banco precisa se declarar de testes com
 *    COMMENT ON DATABASE <nome> IS 'tabloide-testes';
 * 2ª camada (lista de proibição): a URL de teste não pode apontar para o mesmo banco (host + porta +
 *    usuário + nome do banco) de nenhuma URL da aplicação, nem conter o ref de um projeto proibido.
 *    Um banco irmão no mesmo servidor é permitido: hoje os testes usam `tabloide_testes`, ao lado do
 *    `postgres` da homologação, que nunca é apagado.
 */

/** Valor exigido no COMMENT ON DATABASE do banco de testes. */
export const MARCADOR_BANCO_DE_TESTE = 'tabloide-testes';

/** Refs de projetos Supabase que nunca são de teste (dev). Mantenha igual a PROJETOS_PROIBIDOS de scripts/restaurar-backup.sh. */
export const PROJETOS_PROIBIDOS = ['oqqhweplysmevrzmrokq'];

/** Lê o comentário do banco conectado (COMMENT ON DATABASE fica em pg_shdescription). */
export const SQL_MARCADOR_DO_BANCO = `
  SELECT shobj_description(d.oid, 'pg_database') AS marcador, d.datname AS nome
  FROM pg_database d WHERE d.datname = current_database()`;

/**
 * Identidade de um banco Postgres para comparação: host + porta + usuário + nome do banco. No pooler
 * do Supabase o host é compartilhado e o usuário (`postgres.<ref>`) é que separa os projetos; o nome
 * do banco separa bancos irmãos do mesmo projeto. Portas 6543 (transaction) e 5432 (session) do
 * pooler levam ao mesmo banco, então a porta do pooler é normalizada.
 */
export function chaveDoBanco(url: string): string | null {
  try {
    const u = new URL(url);
    if (!u.hostname) return null;
    const host = u.hostname.toLowerCase();
    const porta = host.endsWith('.pooler.supabase.com') ? 'pooler' : u.port || '5432';
    const banco = decodeURIComponent(u.pathname.replace(/^\//, '')) || 'postgres';
    return `${host}:${porta}:${decodeURIComponent(u.username)}:${banco}`;
  } catch {
    return null;
  }
}

/** 2ª camada: lança se a URL de teste coincidir com alguma URL da aplicação ou projeto proibido. */
export function validarUrlDeTeste(
  urlTeste: string,
  urlsDaAplicacao: ReadonlyArray<string | undefined>,
): void {
  const chaveTeste = chaveDoBanco(urlTeste);
  if (chaveTeste === null) {
    throw new Error(
      'DATABASE_URL_TESTE não é uma URL postgres válida (postgres://usuario:senha@host:porta/banco).',
    );
  }
  const chavesProibidas = urlsDaAplicacao
    .filter((u): u is string => Boolean(u))
    .map(chaveDoBanco)
    .filter((c): c is string => c !== null);
  const refProibido = PROJETOS_PROIBIDOS.find((ref) => urlTeste.includes(ref));
  if (chavesProibidas.includes(chaveTeste) || refProibido) {
    throw new Error(
      'DATABASE_URL_TESTE aponta para o mesmo banco (host + porta + usuário + nome do banco) de uma URL ' +
        'da aplicação (.env, .env.local, .env.debug ou DATABASE_URL do ambiente) ou para um projeto ' +
        'proibido. Use um banco só de testes (ex.: tabloide_testes no projeto de homologação).',
    );
  }
}

/** 1ª camada: lança se o banco conectado não tiver o marcador de testes. */
export function exigirMarcador(marcador: string | null | undefined, nomeDoBanco = 'postgres'): void {
  if (marcador?.trim() === MARCADOR_BANCO_DE_TESTE) return;
  throw new Error(
    `O banco "${nomeDoBanco}" não está marcado como banco de testes (comentário atual: ` +
      `${marcador ? `"${marcador}"` : 'nenhum'}). Os testes de integração apagam todas as tabelas, ` +
      'então só rodam num banco marcado. Se este for MESMO o projeto Supabase só de testes, rode nele ' +
      `(SQL Editor): COMMENT ON DATABASE ${nomeDoBanco} IS '${MARCADOR_BANCO_DE_TESTE}';`,
  );
}
