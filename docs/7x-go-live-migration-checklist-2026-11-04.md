# 7x Intelligence | Checklist de estabilidade e preparação para migração

**Conferência:** 2026-11-04 (UTC). **Código:** `tuzin7x/pixel-perfect-replica`. **Origem ativa:** Lovable Cloud, projeto `92cb60c8-1618-48f6-bd01-8230b0446f24`. **Destino em espera:** Supabase `pokureiuqwtemdynrqsw` (`sa-east-1`).

> Uma implementação concluída não é sinônimo de deploy público, nem um backtest equivale a acertos futuros. Este arquivo é a passagem de bastão verificável, não um certificado de que todos os recursos já funcionam na URL publicada.

## 1. Incidente prioritário: bot não mostra escolha

**Causa confirmada:** a exigência introduzida para *palpites certificados* (>=200 resultados Elo prospectivos, calibração e IC95 válidos) era compartilhada com a apresentação da interface; todo Elo atual foi marcado sem palpite oficial, embora os registros das estimativas existam.

**Amostra consultada em produção:** 63 confrontos com ambas as equipes confirmadas nas 48 horas seguintes; 41 têm previsão pré-jogo imutável, 22 ainda não têm previsão registrada. Das 41, 10 têm direção Elo >=58% (23 >=54%). O histórico de 90 previsões Elo registra 24 jogos oficialmente liquidados, 12 acertos e Brier ~0,2555: **modelo não aprovado estatisticamente**.

**Correção integrada à main via [PR #45](https://github.com/tuzin7x/pixel-perfect-replica/pull/45), commit `2e75560b`:**
- [x] Separar lado do palpite certificado (`botViews[].side` / `pickDisplay.side`) da `researchSide` experimental; não usar a segunda em apostas, histórico oficial, stakes, odds ou análise de divergência de mercado.
- [x] Exibir no Painel e ficha “Tendência: equipe · não validada” quando há sinal verificável: Elo registrado >=58% ou forma histórica com amostra e diferença suficientes.
- [x] Mostrar a percentagem **somente** se veio de um modelo registrado; forma exploratória continua “sem %”. Rótulo neutro, sem barra/confiança verde.
- [x] Preservar abstenção quando não existe sinal ou dados suficientes; 22 jogos sem previsão Elo **não são inventados** para preencher o painel.
- [x] Remover o corte global de 100 previsões na consulta do Painel, com paginação por partida e erro explícito no lugar de truncamento silencioso.
- [x] Acrescentar testes de segurança da fronteira entre leitura experimental e palpite formal e de paginação.
- [x] CI da PR #45 **aprovada no commit final** (762 testes, build e TypeScript), merge na `main` realizado; CI da `main` igualmente aprovada.
- [ ] Publicação da nova versão **solicitada**, Lovable retornou `pending` (deployment `a107bec2-3380-4383-a2ea-822765fb2f48`); confirmação de deploy público **da mesma versão** e teste humano: Painel aberto, partida com Elo >=58%, ficha detalhada, jogo sem Elo, mobile, status live, refresh, tela de WinRate e Odds.
- [ ] Confirmar quantidade efetiva de tendências mostradas no horário do teste (não extrapolar 10/41 para outra hora/competição).

## 2. Estado da cópia Supabase própria

A estrutura anterior foi replicada e comparada: 37 tabelas de aplicação, índices, triggers, funções e RLS (detalhes em [supabase-migration-status-2026-11-03.md](./supabase-migration-status-2026-11-03.md)). O próprio usuário criou e confirmou uma conta por e-mail no destino, e perfil, cargos `admin`/`user`, Arena, palpite e Coins foram restabelecidos com mapeamento verificado do UUID, saldo 5 Coins igual ao original.

**Leitura de controle desta rodada (não sincronização):**

| Recurso | Origem Lovable Cloud | Destino Supabase | Situação |
| --- | ---: | ---: | --- |
| Partidas | 3.461 | 3.454 | Delta 7 |
| Equipes | 700 | 699 na primeira cópia | Delta 1 |
| Torneios | 484 | 484 na primeira cópia | Contagem não prova igualdade |
| Previsões | 90 | 81 | Delta 9 |
| Elo/V5 `shadow_forecasts` | 82 | 64 na primeira cópia | Delta 18 |
| Opiniões pré-jogo | 120 | 111 na primeira cópia | Delta 9 |
| Bot picks | 22 | 21 na primeira cópia | Delta 1 |
| Arena do usuário | 1 palpite | 1 palpite | Restaurado, conferir após login real |
| Crons novos ativos | **Não aplicável à origem** | **0** | Correto até o cutover |

Estes valores são **fotografias de momentos diferentes**. Não aplicar uma sincronização apenas por subtração de contagens: também há resultados, odds/status e registros atualizados em linhas existentes, e o histórico é imutável. Somente uma migração delta por chave + datas + reconciliação de dependências pode fechar a lacuna.

## 3. Portões obrigatórios para a nova hospedagem

- [x] Organização Supabase `7x intelligence` vinculada ao workspace `Arthur's Lovable`.
- [x] Banco destino com conta e vínculo admin/Arena/Coins, sem jobs duplicados.
- [x] PR de preparação de OAuth/guard de ambiente [#38](https://github.com/tuzin7x/pixel-perfect-replica/pull/38) criada; compila com chave de CI **fictícia**, mas **a PR continua draft e não está publicada**.
- [ ] Escolher e configurar **nova instância** do site com o mesmo repositório e Supabase externo, ou host de TanStack Start/SSR. O Lovable Cloud original não permite anexar diretamente esse Supabase externo.
- [ ] Rever e integrar PR #38 sem conflitos com `main`; executar build e testes do novo backend com **chave pública de homologação**, não com chaves privadas em repositório.
- [ ] Configurar em segredos privados de hospedagem as credenciais de servidor (service role e integrações), mantendo no navegador **somente** a URL e chave publicável Supabase. Nunca registrar tokens em documentação, URL, prints, logs ou Git.
- [ ] Validar sign-in, refresh, logout, reset de senha, RLS como usuário normal e admin **em sessão real**; configurar OAuth Google nativo e redirect URLs antes de habilitar o botão.
- [ ] Reconectar PandaScore, FACEIT, Polymarket, CitoAPI, Firecrawl e provedores permitidos, respeitando licenças, limites e retorno de erro.
- [ ] Auditar o job scheduler de homologação com jobs desativados: API de sincronização, tabela de status, previsões pré-jogo, adjudicação oficial de vencedores e liquidação idempotente.
- [ ] Fazer delta final em janela controlada; verificar PK/FK, hashes de campos estáveis, contagens, saldos Coins/XP, histórico de bots e anti-retrospectividade.
- [ ] **Somente depois** desligar 3 jobs da origem e ativar os correspondentes no destino, sem execução dupla; observar múltiplos ciclos bem-sucedidos.
- [ ] Testar UI mobile/desktop e páginas de Painel, odds em tempo real, Bot WinRate, histórico, partidas, Arena e configurações; resolver qualquer erro P0/P1.
- [ ] Preparar fallback com endereço antigo, backup de configurações e autorização de retorno. Restaurar jobs **somente num backend por vez**.
- [ ] Trocar endereço público ou DNS apenas após conferência de autenticação, saúde, logs e webhook, com aceite explícito.

## 4. Funcionalidades e evidência do bot

- [x] Cálculo independente de odds; Elo baseado em resultados oficiais com embargo, snapshots imutáveis.
- [x] Histórico Bot WinRate e liquidação com condição de atualização que evita contagem dupla.
- [x] Elo/V5 prospectivos emparelhados, estágio de sombra, sem promoção sem evidência.
- [x] Auditoria por BO1/BO3/BO5, diferença de rating, forma recente e fase de campeonato; dados ausentes explícitos, sem fabricar sinais.
- [ ] Acumular 200+ resultados realmente prospectivos do Elo para avaliação estatística; comprovar calibração e IC95 antes de habilitar o gate certificado.
- [ ] Comparar o V5 pareado contra o Elo com amostra suficiente, intervalo de confiança e possíveis mudanças de competição; não selecionar o melhor só por odds.
- [ ] Verificar identificações FACEIT e dados premium autorizados; atual estado do projeto registra 0 vínculos profissionais verificados.
- [ ] Confirmar licença de redistribuição de dados Polymarket/HLTV/CitoAPI para uso público/comercial antes de anunciar produto disponível comercialmente.
- [ ] Meta 62%+: **não comprovada**, não pode ser marcada concluída apenas com uma configuração no painel.

## 5. Critérios de aceite do incidente de palpites

1. Um jogo com Elo pré-jogo registrado e probabilidade >=58%, ainda sem validação global, exibe uma **tendência experimental com nome da equipe** no card e na ficha; a célula Elo preserva sua percentagem registrada com aviso.
2. A mesma partida mantém palpite formal `null` em `pickDisplay.side`, `botViews[].side` e nas regras de Bot WinRate e stakes, sem manipular odds.
3. Uma partida com forma verificável suficiente mas sem Elo pode exibir só **tendência de forma, sem percentual**.
4. Sem vantagem comprovável, deve continuar “Sem palpite: evidência insuficiente”, sem inventar times.
5. Nenhum jogo deve perder estimativa por truncamento de 100 linhas; um erro de banco vira erro explícito.
6. Previsões antigas, resultados, WinRate, Coins, roles e timestamps não são alterados nesta PR.

**Critério de saída para migração:** a correção de UI está integrada e passou em CI, mas precisa ser confirmada no site público; **a migração do banco permanece pausada** até os demais portões passarem.
