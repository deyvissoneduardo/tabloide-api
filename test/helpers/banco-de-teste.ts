import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { QueryTypes, Sequelize } from 'sequelize';
import { SequelizeStorage, Umzug } from 'umzug';
import { exigirMarcador, SQL_MARCADOR_DO_BANCO, validarUrlDeTeste } from './trava-banco-de-teste';

const PASTA_MIGRATIONS = path.resolve(__dirname, '../../src/database/migrations');
const RAIZ = path.resolve(__dirname, '../..');
const ARQUIVO_ENV_TESTE = path.join(RAIZ, '.env.teste');

/** Arquivos de env da aplicação: as URLs deles nunca podem ser a de teste (SEC-3, 2ª camada). */
// .env.debug era do Docker local (removido); continua na lista só para ampliar as URLs proibidas.
const ARQUIVOS_ENV_DA_APLICACAO = ['.env', '.env.local', '.env.debug'];

/** Lido ao carregar o módulo: criarApp depois troca process.env.DATABASE_URL pela URL de teste. */
const DATABASE_URL_DO_AMBIENTE = process.env.DATABASE_URL;
const DATABASE_URL_MIGRATIONS_DO_AMBIENTE = process.env.DATABASE_URL_MIGRATIONS;

/** Conexões cujo marcador já foi conferido (SEC-3, 1ª camada). */
const bancosConferidos = new WeakSet<Sequelize>();

/** Tabelas limpas entre testes. Cresce nas fases seguintes. */
export const TABELAS = [
  'registros_acesso_painel',
  'acessos_filial',
  'links_itens',
  'lojista_limites',
  'produtos',
  'categorias',
  'panfletos',
  'auditoria_alteracoes',
  'filial_enderecos',
  'filiais',
  'lojista_ativacoes',
  'lojistas',
  'logs_erro',
];

export interface BancoDeTeste {
  url: string;
  sequelize: Sequelize;
  migrador: Umzug<ReturnType<Sequelize['getQueryInterface']>>;
}

export function criarMigrador(sequelize: Sequelize) {
  return new Umzug({
    migrations: {
      glob: ['*.js', { cwd: PASTA_MIGRATIONS }],
      resolve: ({ name, path: arquivo, context }) => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const migration = require(arquivo!);
        return {
          name,
          up: () => migration.up(context, Sequelize),
          down: () => migration.down(context, Sequelize),
        };
      },
    },
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize, tableName: 'sequelize_meta' }),
    logger: undefined,
  });
}

function lerArquivoEnv(arquivo: string): Record<string, string | undefined> {
  return existsSync(arquivo) ? parseEnv(readFileSync(arquivo, 'utf8')) : {};
}

/**
 * Lê DATABASE_URL_TESTE (process.env ou .env.teste) e recusa URL com o mesmo host + porta + usuário
 * de qualquer URL da aplicação. É a 2ª camada: a 1ª é o marcador no banco (garantirBancoDeTeste).
 */
export function resolverUrlDeTeste(): { url: string; ssl: boolean } {
  const envTeste = { ...lerArquivoEnv(ARQUIVO_ENV_TESTE), ...process.env };
  const url = envTeste.DATABASE_URL_TESTE;
  if (!url) {
    throw new Error(
      'DATABASE_URL_TESTE não definida. Crie um projeto Supabase só para testes e informe a URL ' +
        '(session pooler, porta 5432) em .env.teste ou no ambiente. Os testes apagam todas as tabelas.',
    );
  }
  const urlsDaAplicacao = ARQUIVOS_ENV_DA_APLICACAO.map((a) => lerArquivoEnv(path.join(RAIZ, a))).flatMap(
    (env) => [env.DATABASE_URL, env.DATABASE_URL_MIGRATIONS],
  );
  validarUrlDeTeste(url, [...urlsDaAplicacao, DATABASE_URL_DO_AMBIENTE, DATABASE_URL_MIGRATIONS_DO_AMBIENTE]);
  return { url, ssl: (envTeste.DB_SSL_TESTE ?? 'true') === 'true' };
}

/**
 * Conecta ao banco de testes (Supabase), aplica as migrations reais e limpa as tabelas.
 * O banco é compartilhado entre os arquivos de teste (rodam em série, --runInBand), então cada
 * arquivo começa com as tabelas vazias.
 */
export async function iniciarBanco(): Promise<BancoDeTeste> {
  const { url, ssl } = resolverUrlDeTeste();
  // o app de teste (criarApp) lê DB_SSL do process.env
  process.env.DB_SSL = String(ssl);
  const sequelize = new Sequelize(url, {
    logging: false,
    dialectOptions: ssl ? { ssl: { require: true, rejectUnauthorized: false } } : {},
  });
  // antes de qualquer migration ou TRUNCATE
  await garantirBancoDeTeste(sequelize);
  const migrador = criarMigrador(sequelize);
  await migrador.up();
  const banco = { url, sequelize, migrador };
  await limparBanco(banco);
  return banco;
}

/** SEC-3, 1ª camada: só segue se o banco conectado tiver COMMENT ON DATABASE = 'tabloide-testes'. */
export async function garantirBancoDeTeste(sequelize: Sequelize): Promise<void> {
  if (bancosConferidos.has(sequelize)) return;
  const [linha] = await sequelize.query<{ marcador: string | null; nome: string }>(SQL_MARCADOR_DO_BANCO, {
    type: QueryTypes.SELECT,
  });
  exigirMarcador(linha?.marcador, linha?.nome);
  bancosConferidos.add(sequelize);
}

export async function limparBanco(banco: BancoDeTeste): Promise<void> {
  await garantirBancoDeTeste(banco.sequelize);
  await banco.sequelize.query(`TRUNCATE ${TABELAS.join(', ')} RESTART IDENTITY CASCADE`);
}

export async function encerrarBanco(banco: BancoDeTeste | undefined): Promise<void> {
  await banco?.sequelize.close();
}
