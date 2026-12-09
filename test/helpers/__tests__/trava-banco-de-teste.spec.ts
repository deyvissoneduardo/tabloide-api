import type { Sequelize } from 'sequelize';
import { garantirBancoDeTeste, limparBanco, type BancoDeTeste } from '../banco-de-teste';
import {
  chaveDoBanco,
  exigirMarcador,
  MARCADOR_BANCO_DE_TESTE,
  validarUrlDeTeste,
} from '../trava-banco-de-teste';

const POOLER = 'aws-0-sa-east-1.pooler.supabase.com';
const DEV = `postgresql://postgres.oqqhweplysmevrzmrokq:senha@${POOLER}:5432/postgres`;
const TESTE = `postgresql://postgres.abcdefghijklmnopqrst:outra@${POOLER}:5432/postgres`;

describe('Funcionalidade: trava do banco de testes de integração (SEC-3)', () => {
  describe('Cenário: chave do banco', () => {
    it('Então é host + porta + usuário + banco, com porta 5432 e banco postgres por padrão', () => {
      expect(chaveDoBanco('postgres://Ana@DB.Local/x')).toBe('db.local:5432:Ana:x');
      expect(chaveDoBanco('postgres://Ana@db.local')).toBe('db.local:5432:Ana:postgres');
      expect(chaveDoBanco(TESTE)).toBe(`${POOLER}:pooler:postgres.abcdefghijklmnopqrst:postgres`);
      expect(chaveDoBanco('não é url')).toBeNull();
    });

    it('E as portas 6543 e 5432 do pooler do Supabase dão a mesma chave (mesmo banco)', () =>
      expect(chaveDoBanco(TESTE.replace(':5432/', ':6543/'))).toBe(chaveDoBanco(TESTE)));
  });

  describe('Esquema do Cenário: 2ª camada (lista de proibição)', () => {
    it('Dado o mesmo banco com senha diferente, então recusa', () =>
      expect(() =>
        validarUrlDeTeste('postgres://app:x@db.local:5432/app', ['postgres://app:y@db.local:5432/app']),
      ).toThrow(/mesmo banco/));

    it('Dado o banco da aplicação pela outra porta do pooler, então recusa', () =>
      expect(() => validarUrlDeTeste(TESTE, [TESTE.replace(':5432/', ':6543/')])).toThrow(/mesmo banco/));

    it('Dado um banco irmão (tabloide_testes) no mesmo projeto da aplicação, então aceita', () =>
      expect(() =>
        validarUrlDeTeste(TESTE.replace('/postgres', '/tabloide_testes'), [
          TESTE,
          TESTE.replace(':5432/', ':6543/'),
        ]),
      ).not.toThrow());

    it('Dado o ref do projeto de dev, então recusa mesmo sem .env', () =>
      expect(() => validarUrlDeTeste(DEV, [])).toThrow(/projeto proibido/));

    it('Dado URL inválida, então recusa', () =>
      expect(() => validarUrlDeTeste('xyz', [])).toThrow(/não é uma URL/));

    it('Dado outro projeto no mesmo pooler, então aceita (o usuário separa os projetos)', () =>
      expect(() =>
        validarUrlDeTeste(TESTE, [DEV.replace('oqqhweplysmevrzmrokq', 'outroprojeto'), undefined, 'lixo']),
      ).not.toThrow());

    it('Dado outra porta no mesmo host e usuário, então aceita', () =>
      expect(() =>
        validarUrlDeTeste('postgres://app@db.local:6543/x', ['postgres://app@db.local:5432/x']),
      ).not.toThrow());
  });

  describe('Esquema do Cenário: 1ª camada (marcador no banco)', () => {
    it('Dado o marcador, então segue', () =>
      expect(() => exigirMarcador(MARCADOR_BANCO_DE_TESTE)).not.toThrow());

    it.each([null, undefined, '', 'produção', 'tabloide'])('Dado %p, então recusa ensinando o comando', (m) =>
      expect(() => exigirMarcador(m)).toThrow("COMMENT ON DATABASE postgres IS 'tabloide-testes';"),
    );

    it('E o marcador vale exatamente "tabloide-testes"', () =>
      expect(MARCADOR_BANCO_DE_TESTE).toBe('tabloide-testes'));
  });

  describe('Cenário: o TRUNCATE só roda depois do marcador conferido', () => {
    const umBanco = (marcador: string | null) => {
      const query = jest.fn(async (sql: string) =>
        sql.includes('pg_database') ? [{ marcador, nome: 'postgres' }] : [],
      );
      return { banco: { sequelize: { query } as unknown as Sequelize } as BancoDeTeste, query };
    };

    it('Dado banco sem marcador, então recusa e o TRUNCATE não roda', async () => {
      const { banco, query } = umBanco(null);
      await expect(limparBanco(banco)).rejects.toThrow(/não está marcado como banco de testes/);
      expect(query.mock.calls.some(([sql]) => sql.includes('TRUNCATE'))).toBe(false);
    });

    it('Dado banco marcado, então TRUNCATE roda e o marcador é conferido uma vez por conexão', async () => {
      const { banco, query } = umBanco('tabloide-testes');
      await limparBanco(banco);
      await limparBanco(banco);
      await garantirBancoDeTeste(banco.sequelize);
      expect(query.mock.calls.filter(([sql]) => sql.includes('pg_database'))).toHaveLength(1);
      expect(query.mock.calls.filter(([sql]) => sql.includes('TRUNCATE'))).toHaveLength(2);
    });
  });
});
