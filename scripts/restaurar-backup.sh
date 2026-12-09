#!/usr/bin/env bash
# Teste de restauração do backup (RNF08). Mensal, no primeiro domingo; registre o resultado
# em docs/operacao/backup.md. Uso:
#   BACKUP_S3_ENDPOINT=... AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... \
#   BACKUP_AGE_IDENTITY=~/.config/tabloide/backup.key CODIGO_FILIAL_TESTE=k7Qm2xPa \
#   DATABASE_URL_RESTAURACAO=postgres://usuario@host:5432/postgres scripts/restaurar-backup.sh [AAAA/MM/DD]
#
# DATABASE_URL_RESTAURACAO: banco VAZIO, só para este teste (ex.: projeto Supabase descartável).
#   O script recusa o projeto de dev e aborta se o banco já tiver tabelas em `public`.
# Senha: NÃO a coloque na URL (ela apareceria na lista de processos e no histórico do shell).
#   Exporte PGPASSWORD só nesta sessão (`read -rs PGPASSWORD && export PGPASSWORD`) ou use
#   ~/.pgpass (chmod 600; linha `host:5432:postgres:usuario:senha`). pg_restore, psql e o
#   sequelize-cli (node-postgres) leem os dois.
# SSL: ligado por padrão (Supabase); DB_SSL_RESTAURACAO=false só para um Postgres local sem TLS.
# Precisa de pg_restore e psql (cliente Postgres 16) instalados. O projeto não usa Docker.
set -euo pipefail

BUCKET="${BACKUP_BUCKET:-tabloide-backups}"
DIA="${1:-$(date -u +%Y/%m/%d)}"
URL="${DATABASE_URL_RESTAURACAO:?informe DATABASE_URL_RESTAURACAO (banco vazio só para a restauração)}"
SSL="${DB_SSL_RESTAURACAO:-true}"
# projetos que nunca recebem uma restauração de teste (dev); produção nunca deve estar nesta URL.
# Mantenha igual a PROJETOS_PROIBIDOS de test/helpers/trava-banco-de-teste.ts.
PROJETOS_PROIBIDOS=("oqqhweplysmevrzmrokq")
PASTA="$(mktemp -d)"
INICIO=$(date +%s)

limpar() {
  rm -rf "$PASTA"
}
trap limpar EXIT

for ref in "${PROJETOS_PROIBIDOS[@]}"; do
  if [[ "$URL" == *"$ref"* ]]; then
    echo "ERRO: DATABASE_URL_RESTAURACAO aponta para o projeto $ref (dev). Use um banco descartável." >&2
    exit 1
  fi
done

echo "==> O banco de destino está vazio?"
TABELAS_EXISTENTES=$(psql "$URL" -At -v ON_ERROR_STOP=1 -c \
  "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")
if [ "$TABELAS_EXISTENTES" != "0" ]; then
  echo "ERRO: o banco de destino já tem $TABELAS_EXISTENTES tabela(s) em public. A restauração só roda" \
    "num banco vazio, para não misturar nem sobrescrever dados." >&2
  exit 1
fi

echo "==> Baixando db/$DIA.dump.age"
aws s3 cp "s3://$BUCKET/db/$DIA.dump.age" "$PASTA/backup.dump.age" --endpoint-url "$BACKUP_S3_ENDPOINT"

echo "==> Descriptografando"
age -d -i "$BACKUP_AGE_IDENTITY" -o "$PASTA/backup.dump" "$PASTA/backup.dump.age"

echo "==> pg_restore (para no primeiro erro e desfaz tudo)"
pg_restore -d "$URL" --exit-on-error --single-transaction --no-owner "$PASTA/backup.dump"

echo "==> Migrations em dia?"
DATABASE_URL_MIGRATIONS="$URL" DB_SSL="$SSL" npx sequelize-cli db:migrate:status | tee "$PASTA/status.txt"
if grep -q '^down' "$PASTA/status.txt"; then
  echo "ERRO: há migrations pendentes no backup" >&2
  exit 1
fi

echo "==> Consultas de sanidade"
psql "$URL" -At -v ON_ERROR_STOP=1 -c "
  SELECT 'lojistas', count(*) FROM lojistas
  UNION ALL SELECT 'filiais', count(*) FROM filiais WHERE deleted_at IS NULL
  UNION ALL SELECT 'produtos', count(*) FROM produtos WHERE deleted_at IS NULL;"

if [ -n "${CODIGO_FILIAL_TESTE:-}" ]; then
  # o código vai como variável do psql (:'codigo' cita o valor), nunca interpolado no SQL
  psql "$URL" -At -v ON_ERROR_STOP=1 -v codigo="$CODIGO_FILIAL_TESTE" <<'SQL'
SELECT f.nome, l.nome_fantasia, a.status FROM filiais f
JOIN lojistas l ON l.id = f.tenant_id JOIN lojista_ativacoes a ON a.lojista_id = l.id
WHERE f.codigo_publico = :'codigo' AND f.deleted_at IS NULL;
SQL
fi

echo "==> Restauração concluída em $(( $(date +%s) - INICIO )) s (meta: < 1 h)"
