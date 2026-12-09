// Sobe a API em watch com o .env (Supabase). O projeto não usa mais Docker (08/12/2026).
// Uso: npm run start:dev
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { parseEnv } = require('node:util');

const ARQUIVO = '.env';

function main() {
  if (!fs.existsSync(ARQUIVO)) throw new Error(`${ARQUIVO} não encontrado`);
  console.log(`Usando ${ARQUIVO} (Supabase)`);

  // o .env sobrescreve o que já estiver em process.env (vem por último no spread); o processo filho
  // recebe o resultado, e no ConfigModule o process.env tem precedência sobre o .env
  const env = { ...process.env, ...parseEnv(fs.readFileSync(ARQUIVO, 'utf8')) };
  const nest = spawn('npx', ['nest', 'start', '--watch'], { stdio: 'inherit', env });
  nest.on('exit', (codigo) => process.exit(codigo ?? 0));
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
