-- Comandos de referência do administrador (RN03). A aplicação não executa este arquivo.
-- A mudança leva até TENANT_STATUS_CACHE_TTL_MS (padrão 30 s) para valer no painel.

-- Lojistas aguardando ativação, mais antigos primeiro
SELECT l.id, l.nome_fantasia, l.email, l.whatsapp, l.created_at
FROM lojistas l JOIN lojista_ativacoes a ON a.lojista_id = l.id
WHERE a.status = 'AGUARDANDO_ATIVACAO'
ORDER BY l.created_at;

-- Ativar
UPDATE lojista_ativacoes SET status = 'ATIVO', observacao = '...' WHERE lojista_id = '<uuid>';

-- Desativar (painel só leitura, página pública fora do ar)
UPDATE lojista_ativacoes SET status = 'DESATIVADO', observacao = '...' WHERE lojista_id = '<uuid>';

-- Botões das lojas de aplicativos (RN67): só o booleano true libera; || preserva as outras chaves.
-- Vale no painel ao recarregar e na página pública em até ~90 s.

-- Liberar as duas (para liberar só uma, envie só a chave dela)
UPDATE lojista_ativacoes
SET funcionalidades = funcionalidades || '{"lojaAndroid": true, "lojaIos": true}'::jsonb
WHERE lojista_id = '<uuid>'
RETURNING lojista_id, funcionalidades;

-- Retirar só a iOS (o link fica guardado)
UPDATE lojista_ativacoes
SET funcionalidades = funcionalidades || '{"lojaIos": false}'::jsonb
WHERE lojista_id = '<uuid>'
RETURNING lojista_id, funcionalidades;

-- Quem está liberado
SELECT l.id, l.nome_fantasia, a.funcionalidades
FROM lojistas l JOIN lojista_ativacoes a ON a.lojista_id = l.id
WHERE a.funcionalidades @> '{"lojaAndroid": true}' OR a.funcionalidades @> '{"lojaIos": true}';

-- Link e QR Code por produto e por categoria (RN72): só o booleano true libera; || preserva as outras chaves.
-- Vale no painel ao reabrir a tela e na página pública em até ~90 s.

-- Liberar os dois (para liberar só um, envie só a chave dele)
UPDATE lojista_ativacoes
SET funcionalidades = funcionalidades || '{"linkProduto": true, "linkCategoria": true}'::jsonb
WHERE lojista_id = '<uuid>'
RETURNING lojista_id, funcionalidades;

-- Retirar só o de categoria (os endereços ficam guardados e voltam iguais)
UPDATE lojista_ativacoes
SET funcionalidades = funcionalidades || '{"linkCategoria": false}'::jsonb
WHERE lojista_id = '<uuid>'
RETURNING lojista_id, funcionalidades;

-- Quem está liberado
SELECT l.id, l.nome_fantasia, a.funcionalidades
FROM lojistas l JOIN lojista_ativacoes a ON a.lojista_id = l.id
WHERE a.funcionalidades @> '{"linkProduto": true}' OR a.funcionalidades @> '{"linkCategoria": true}';
