# Changelog

Todas as mudanças relevantes da API do Tabloide Digital. O formato segue o
[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[Versionamento Semântico](https://semver.org/lang/pt-BR/). As tags são criadas por
`npm run release` (`scripts/release.sh`) no merge da PR para a `main`.

## [Não lançado]

### Segurança
- **RLS em todas as tabelas de `public`.** `anon` e `authenticated` não leem nem gravam nada
  pelo PostgREST; os outros roles seguem valendo pelos `GRANT`s.

### Corrigido
- **Erro 500 ao ligar o link de um produto ou de uma categoria.** O RLS sem políticas bloqueava o role
  da API em `links_itens`, `logs_erro`, `acessos_filial` e `registros_acesso_painel`.

## [1.2.0] - 2026-12-26

### Adicionado
- **Botões das lojas de aplicativos (RN67–RN71).**
  - **Liberação:** por lojista e por loja, direto no banco, em
    `lojista_ativacoes.funcionalidades` (`lojaAndroid`, `lojaIos`).
  - **Aparência:** `GET` e `PATCH /v1/painel/lojista/pagina` ganham `lojasApp`, só com
    links da Google Play e da App Store. Loja não liberada responde 403
    `FUNCIONALIDADE_NAO_LIBERADA`.
  - **Página pública:** expõe `lojista.lojasApp` só com as lojas liberadas e com link.
  - **Nova rota `POST /v1/publico/filiais/:codigo/cliques-loja-app/:loja`**, com as
    mesmas regras do clique no WhatsApp.
  - **Painel de acessos:** ganha `cliquesLojasApp`, com o total de cada loja liberada.
- **Edição e reativação de produto vencido (RN26).** O `PATCH` e as rotas de foto aceitam
  produto vencido. Sem mudar as datas, ele continua vencido; com novas datas, volta a
  vigente ou agendado, com o mesmo link. Se só `dataLimite` mudar, o início passa a ser
  hoje. A view devolve `editavel` e `dataInicioEditavel` verdadeiros. Panfletos vencidos e
  itens excluídos continuam bloqueados.
- **Link e QR Code por produto e por categoria (RN72–RN83).**
  - **Liberação:** por lojista, direto no banco, em `lojista_ativacoes.funcionalidades`
    (`linkProduto`, `linkCategoria`). Nova rota `GET /v1/painel/lojista/funcionalidades`.
  - **Cadastro:** produto e categoria aceitam `linkAtivo` e devolvem
    `link { codigo, url, acessos }`. O endereço nunca muda.
  - **QR Code e etiqueta:** `GET /v1/painel/filiais/:filialId/links/:codigo/qrcode` (SVG ou
    PNG) e `.../etiqueta` (PDF A6, com preço opcional).
  - **Página QR Codes:** `GET` e `PATCH /v1/painel/filiais/:filialId/links` listam e ligam
    ou desligam um item, a filial ou todos.
  - **Filial:** ganha `qrCodeAtivo`. Desligada, a página pública e os links dela
    respondem 404.
  - **Página pública:** aceita `?link=<código>` e devolve `link` com o item, ou
    `disponivel: false` se ele estiver fora do ar.
  - **Migrations:** `links_itens` e `filiais.qrcode_ativo`.

## [1.1.0] - 2026-12-09

### Adicionado
- **WhatsApp por filial (RN62–RN66).**
  - **Cadastro:** a filial pode ter um WhatsApp (opcional, com DDD) e uma mensagem
    pré-preenchida de até 500 caracteres, com várias linhas. Sem mensagem, vale o
    texto padrão.
  - **Página pública:** expõe `filial.whatsapp { numero, mensagem }` só quando há
    número (exceção à RN28).
  - **Nova rota `POST /v1/publico/filiais/:codigo/cliques-whatsapp`:**
    - responde 204, sem corpo e com `no-store`;
    - código inexistente ou lojista inativo recebe o mesmo 404 do GET;
    - aplica as exclusões do RN50;
    - só conta com `Origin` ausente ou igual a `PUBLIC_BASE_URL`.
  - **Painel de acessos:** ganha `cliquesWhatsapp`, `taxaCliqueWhatsapp` e os cliques
    por filial e por dia. Filial excluída aparece se teve acessos ou cliques (RN57).
- **LGPD e Marco Civil (RN59–RN61).**
  - Aceite dos termos com versão.
  - Encerramento da conta.
  - Exportação dos dados do lojista.
  - Registros de acesso ao painel.
- **Painel de acessos (RN50–RN58).**
  - Contagem agregada de acessos à página pública por filial, data e hora local
    (`acessos_filial`), sem dado do consumidor.
  - Resumo por lojista, por filial, por dia e por panfleto, com pico de acesso.
  - Acesso aberto pelo painel (`origem=painel`) não conta.
- **Utilitários de data:** `dataEHoraNoFuso`, `somarDias` e `diasEntre`.
- **Agents especialistas** (backend, DBA, code review e DevSecOps) para o fluxo de
  desenvolvimento.

### Alterado
- A auditoria da filial grava o WhatsApp mascarado (`+55119****4321`) e a mensagem
  só como `"alterada"`. Assim, nenhum dado pessoal fica guardado para sempre na
  tabela imutável.
- O 404 público fora de GET/HEAD sai com `Cache-Control: no-store`.
- O CORS de `/v1/publico` aceita `POST`, sem credenciais.
- O registro de acessos e o de cliques compartilham o limite de 250 ms
  (`gravarComLimite`): a gravação nunca falha a requisição.

### Segurança
- `compression` 1.8.2: corrige o vazamento de memória em respostas abortadas (DoS).
- `multer` 2.5.0, via `@nestjs/platform-express` 11.2.12.
- Com isso, `npm audit --omit=dev` fica sem vulnerabilidades high.

### Removido
- **Docker:** saíram o `Dockerfile`, o `docker-compose` (inclusive o de carga), o
  pgAdmin, o script `db:up` e `@testcontainers/postgresql`.
- **Testes de integração:** passam a rodar num banco Supabase só de testes
  (`DATABASE_URL_TESTE`, em `.env.teste`). Duas travas protegem os outros bancos:
  - o banco precisa ter o marcador `COMMENT ON DATABASE ... 'tabloide-testes'`;
  - a URL é recusada se for o banco da aplicação ou o projeto de dev.
- Ver a revisão da ADR 0014.

### Banco (migrations)
- `20261208000000-adicionar-whatsapp-filiais`: `filiais.whatsapp` (CHECK de formato)
  e `filiais.whatsapp_mensagem`.
- `20261208000100-adicionar-cliques-whatsapp-acessos-filial`: cria
  `acessos_filial.cliques_whatsapp` e troca o CHECK de quantidade. Só expande o
  schema. O `down` apaga as linhas que só têm cliques.
- Migrations de `acessos_filial` (RN50–RN52) e de LGPD (aceite dos termos,
  encerramento e `registros_acesso_painel`).

## [1.0.1] - 2026-11-04

### Adicionado
- Endereço estruturado da filial.
- Chave "mostrar só o panfleto" por filial (RN44).
- Página pública:
  - ordem das categorias e produtos por filial;
  - chave `sePanfleto`;
  - panfleto em PDF.
- Aparência da página por lojista: banner, nome da categoria e 10 cores (RN46–RN48).
- Gravação de erros inesperados na tabela `logs_erro`.
- Script de release com tag manual e proteção da `main`.

### Alterado
- O CORS do painel em produção aceita `http://localhost:<porta>` exato.
- Atualizações de dependências: `body-parser` 2.4.0 e `fast-uri` 3.1.9.

## [1.0.0] - 2026-10-22

### Adicionado
- Primeira versão da API do Tabloide Digital.
- Auth JWT e isolamento multi-tenant entre lojistas (RNF04/RNF05).
- Lojistas, com identidade visual (cores e logo, RN06).
- Filiais, com CRUD, QR Code e exclusão em cascata.
- Panfletos com vigência, sem sobreposição de períodos.
- Categorias (RN18–RN20) e produtos por filial.
- Mídia, com pipeline de imagens e armazenamento no Supabase.
- Página pública da filial.
- Auditoria de preço, datas e fuso (RNF07) e limites por lojista (RNF12).
- Operação:
  - health checks;
  - métricas;
  - hardening HTTP e rate limit;
  - spec OpenAPI/Swagger em `/docs`.

[1.2.0]: https://github.com/deyvissoneduardo/tabloide-api/compare/v.1.1.0...v1.2.0
[1.1.0]: https://github.com/deyvissoneduardo/tabloide-api/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/deyvissoneduardo/tabloide-api/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/deyvissoneduardo/tabloide-api/releases/tag/v1.0.0
