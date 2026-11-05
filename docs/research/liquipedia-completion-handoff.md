# Conclusão operacional da pesquisa Liquipedia

O código foi integrado no PR #80 (`e32ec65`). O Lovable informou a aplicação e validação da migração no backend atual; o commit `48c5491` registrou a migração canônica **0020** e os tipos do banco. O original 0024 foi arquivado fora da pasta executável. Não reaplicar nenhum dos dois arquivos nem modificar o journal do banco.

## O que falta

1. Obter a lista **atual** de equipes com jogos nas próximas 48 h e seus UUIDs/vínculos, usando a conexão administrativa do backend de produção atual.
2. Confirmar identidades exatas na Liquipedia e registrar os vínculos pelo fluxo administrativo existente. Ainda não há comprovação de vínculos na última informação recebida; não inventar IDs, jogos ou mapeamentos.
3. Executar uma única pesquisa limitada e conferir seu log final e as contagens reais. Sem vínculos revisados, o resultado esperado é zero chamadas/importações e indicação de pendências, não sucesso de coleta.

Esta sessão Codex tem acesso ao código/GitHub, mas não tem ferramenta SQL, credencial de backend ou sessão administrativa. As consultas diretas ao gateway publicado retornaram HTTP 403 antes de uma resposta SQL utilizável. Isso não valida RLS, contagens ou estado de RPCs. O MCP existente do app é somente leitura e também exige OAuth; ele não executa a pesquisa. Não criar endpoints públicos nem usar credenciais expostas para contornar esses limites.

## Texto para o Claude com acesso ao backend

> Finalize apenas a ativação operacional da pesquisa Liquipedia do projeto CS2 Intelligence / 7x Intelligence, repositório `tuzin7x/pixel-perfect-replica`, Lovable `92cb60c8-1618-48f6-bd01-8230b0446f24`.
>
> A migração já foi aplicada e validada pelo Lovable; sua versão canônica é `drizzle/migrations/0020_liquipedia_roster_research.sql`. **Não reaplique SQL, não altere schema, grants, segredos, agendadores, modelos ou históricos.** O antigo arquivo 0024 é somente referência arquivada.
>
> Use a conexão administrativa/backend já autenticada do projeto atual. Confirme o destino antes de agir: não faça cutover nem use o Supabase externo cuja migração está pausada. Se você só tiver acesso ao GitHub, informe que falta conexão administrativa/execução backend; não peça tokens ou senhas no chat nem tente contornar autenticação.
>
> Execute por leitura `scripts/research/liquipedia-pending-teams.sql` e reporte o horário de corte, equipes (nome/UUID), horários dos jogos e vínculos existentes. A consulta não chama provedores, não adquire leases e não escreve dados. Confira também as tabelas/RPCs e as restrições já relatadas pelo Lovable, sem reaplicar mudanças.
>
> Revise a identidade exata de até duas equipes elegíveis, incluindo academia/reservas. Use exclusivamente a API oficial MediaWiki para consultar páginas, sem HTML, HLTV, proxies ou CAPTCHA. Respeite User-Agent com o contato já configurado, gzip, cache, o gate compartilhado e o intervalo mínimo de 2s após cada resposta. Não una equipes/jogadores por semelhança de nome. Se não houver evidência suficiente, deixe o vínculo pendente e explique o motivo.
>
> Registre vínculos somente pela operação administrativa existente (`linkLiquipediaTeam`, que valida a página e grava vínculo/comprovante atomicamente). Execute uma pesquisa por `runManualSync` com `sourceId: "liquipedia"`, como administrador, usando o backend já configurado; ele chama `runLiquipediaRosterResearch`. Preserve os limites existentes: até duas equipes, quatro chamadas e orçamento de 20s por execução. Não chame `fetch` diretamente para substituir o gate, não force liberação de leases e respeite `Retry-After`.
>
> Confira o log `liquipedia_roster_research` concluído e reporte `teamsEligible`, `teamsMapped`, `teamsCached`, `attemptedTeams`, `requests`, `entriesStored`, `resolvedEntriesStored`, `playersCreated`, `unresolvedEntries`, status e motivos de falha/adiamento. Mostre as equipes que continuam sem vínculo. Diferencie sucesso, parcial, erro e execução pulada. Se tudo estiver em cache ou sem vínculos, informe zero chamadas/importações reais.
>
> Preserve CC BY-SA 3.0, fonte/URL/revisão/coleta e datas ambíguas. A fonte só informa conexão com registros resolvidos; `enabled` permanece como estava. Não alimente V7, probabilidades, palpites ou WinRate. Não declare importação realizada sem registros e log correspondentes. Entregue o resultado real e qualquer acesso ou vínculo ainda pendente.
