# Extensao-Ptrotheus

## Versão 6.3.4

[Baixar atualização para Windows](atualizacoes/Atualizacao_Protheus_6.3.4.zip)

Extraia o ZIP na pasta própria **Atualizacao_Protheus_6.3.4** e execute **ATUALIZAR.cmd**. Recarregue a extensão no Edge e reabra o Protheus.

O instalador recompila o helper pelo código-fonte, faz backup e atualiza a instalação existente. Após o sucesso, mantém os três backups mais recentes e remove a pasta extraída se ela contiver apenas os arquivos do pacote. O executável antigo em `helper/` não é o da versão atual. Use o instalador.

### Notas fiscais

- Seleção de até 20 PDFs na Administradora e na Corretora.
- Prioridade para a data de competência completa no campo de emissão do ERP.
- Conferência em lote com opção de usar pedidos existentes, autorizar novos ou cancelar. Notas de comissão não geram novo pedido.
- Espera pela tela de Documento de Entrada e validação da data-base antes da inclusão.

### Otimizações 6.3.3

- Conferência dos extremos da grade independente da quantidade de linhas, com espera por atualizações tardias e paginação completa quando necessária.
- Atualizações de página são detectadas antes do fim da espera máxima.
- Consulta de anexos reutilizada somente se todos os registros da consulta completa continuam presentes e idênticos na tela; qualquer diferença invalida a consulta.
- Uma varredura por árvore de componentes, sem guardar alvos entre cliques.
- Índice único de fornecedores, lista em blocos de 100 e botão para mostrar mais. Busca e seleção por loja preservadas.
- Proteção consulta a visibilidade a cada ação, mas evita reenviar comandos idênticos dentro de um segundo.
- Limpeza das chaves de sessão corretas ao fechar a aba, preservando outras abas.

Validação local: execute `node tests/performance.cjs` na raiz. As simulações incluem paginação, resposta tardia, cancelamento, identidade das notas, fornecedores e isolamento entre abas. Na grade estática de 12 linhas, as esperas simuladas caíram de 17,3 para 8,6 segundos. Grades de até 10 linhas agora também aguardam atualização tardia e podem levar mais tempo na primeira consulta. Não é medição de velocidade no ERP real. Não houve teste de gravação em produção; o instalador Windows precisa ser validado no Windows.

### Correção 6.3.4

Leitura da data-base atual da janela principal independente da posição do cabeçalho na viewport e do estado maximizado/restaurado. Mantém bloqueios para data ausente, ambígua, oculta ou oriunda de um modal. O clique no cabeçalho continua exigindo visibilidade. Não reutiliza uma data antiga.

O log 10D5 confirmou grade vazia válida e falha posterior na leitura da data-base, antes de gravar a entrada. A regra de zero registros continua válida no fluxo individual e no lote. O suporte a vários filtros selecionados simultaneamente permanece pendente de confirmação do comportamento do gerenciador (união ou interseção), para não ocultar duplicidades. Teste adicional: `node tests/header-date.cjs`. Requer validação no Protheus real.
