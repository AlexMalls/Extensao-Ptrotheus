# Extensao-Ptrotheus

## Versão 7.2.20

[Baixar atualização para Windows](atualizacoes/Atualizacao_Protheus_7.2.20.zip)

Extraia o ZIP em uma pasta própria e execute **ATUALIZAR.cmd**. Depois recarregue a extensão em `edge://extensions` e reabra o Protheus.

O atualizador faz backup antes de substituir os cinco arquivos da extensão, mantém os três backups mais recentes e fecha o CMD após sucesso. Em caso de erro, mantém a janela aberta. Remove sua própria pasta extraída somente quando o nome e o conteúdo correspondem ao pacote. Os arquivos estão diretamente na raiz do ZIP.

O ZIP atualiza uma instalação existente em `%USERPROFILE%\Documents\Projetos TI\ProtheusAutomations`. Atualiza somente a extensão e exige o helper já instalado. Para uma instalação antiga, sincronize também os arquivos de `helper/` deste repositório com o programa fechado; preserve o registro do Native Messaging e seus caminhos locais. O executável em `helper/` acompanha o último estado do projeto fornecido pelo usuário; não foi recompilado nesta sincronização.

### Funcionalidades e correções atuais

- Rotinas de notas fiscais e reembolsos nos ambientes Administradora e Corretora, além das rotinas financeiras existentes.
- Emissão no ERP prioriza a data de competência completa identificada no documento.
- Leitura da data-base pelo contexto do cabeçalho, mesmo com IDs dinâmicos. Datas ausentes, conflitantes, ocultas ou pertencentes a formulários continuam bloqueadas.
- Consulta de vários fornecedores em um único filtro: `(Fornecedor A OU Fornecedor B …) E DT Emissão >= data inicial`. Zero registros é resultado válido.
- Uma escolha para autorizar os pedidos do lote, usar existentes ou cancelar. Possível duplicidade exige autorização explícita; notas de comissão preservam sua regra própria.
- Centro de custo do primeiro item do pedido replicado aos seguintes, com validação antes de salvar.
- Campos recuperados por molde visual sem ambiguidade aparecem normalmente; divergências e erros continuam destacados em laranja.
- Cancelamento, verificação da identidade do documento e proteção contra repetição de cliques de gravação com resultado incerto.

### Mútuos em sequência (7.2.20)

O primeiro título do dia mantém `AAAAMMDD`; os seguintes recebem os sufixos `1`, `2` etc. A numeração considera todas as linhas de mútuo do extrato, inclusive as já baixadas, e preserva a ordem original das linhas do Excel. O programa conclui a inclusão e a baixa de cada mútuo antes de iniciar o próximo. Números ocupados e respostas incertas bloqueiam novas ações. O limite real do campo é conferido antes do preenchimento.

A ausência de DT Baixa continua explicitamente registrada no log. Nessa situação, a comprovação de Salvar só vale na execução atual; não é persistida como título pago.

### Validação

Com Node.js instalado, execute `npm test` na raiz. Não há dependências para instalar.

A suíte reúne 119 cenários locais simulados de datas, filtros, paginação e desempenho, cancelamento, gravação, escolha de pedidos, centro de custo e conferência visual. Não substitui a validação no Protheus nem testa o instalador em Windows.

Os testes antigos `filter-selection.cjs`, `group-filters.cjs` e `header-date.cjs` dependiam das estruturas da versão 6.3.5 e foram substituídos por `filters.cjs` e `regression.cjs`. Permanecem disponíveis no histórico do Git. `performance.cjs` foi preservado e validado com o código atual.
