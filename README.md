# Extensao-Ptrotheus

## Versão 7.3.1

### Instalação em outro computador (Windows)

[Baixar instalador completo 7.3.1](instaladores/Instalador_Completo_Protheus_7.3.1.zip). Não exige versões anteriores.

1. Extraia o ZIP inteiro e execute `Instalar.cmd`.
2. No Edge, abra `edge://extensions/` e ative o modo de desenvolvedor.
3. Em **Carregar sem compactação**, selecione a pasta `extensao` indicada pelo instalador.
4. Copie o ID da extensão para o CMD e pressione Enter para vincular o helper.
5. Reabra o Protheus e autorize a pasta `Logs` no painel de debug.

O instalador não sobrescreve instalações existentes. Compila o helper no Windows e executa o teste nativo de importação do Plano Jorge. Adapta os caminhos de OneDrive e LOGs ao usuário do computador; para outro local do OneDrive, configure `OneDrivePositiva.txt` conforme o LEIA-ME incluído. Requer a pasta corporativa sincronizada e permissões de TI. Não transfere moldes e configurações locais de outro perfil.

### Atualização de instalação existente

[Baixar atualização 7.3.1 para Windows](atualizacoes/Atualizacao_Protheus_7.3.1.zip) — requer 7.2.29.

Para atualizar uma instalação 7.2.24, aplique os ZIPs em ordem: [7.2.25](atualizacoes/Atualizacao_Protheus_7.2.25.zip) → [7.2.26](atualizacoes/Atualizacao_Protheus_7.2.26.zip) → [7.2.27](atualizacoes/Atualizacao_Protheus_7.2.27.zip) → [7.2.28](atualizacoes/Atualizacao_Protheus_7.2.28.zip) → [7.2.29](atualizacoes/Atualizacao_Protheus_7.2.29.zip) → [7.3.1](atualizacoes/Atualizacao_Protheus_7.3.1.zip). Caso esteja em uma versão anterior, use primeiro a [7.2.24](atualizacoes/Atualizacao_Protheus_7.2.24.zip), conforme os requisitos do pacote.

Extraia cada ZIP em uma pasta exclusiva com seu nome e execute **ATUALIZAR.cmd**. Os pacotes verificam a versão anterior, fazem backup e substituem os arquivos da extensão. Desde 7.2.27, a pasta extraída inteira é removida após sucesso, quando as verificações de segurança permitem. Não extraia sobre a instalação nem junto de arquivos que queira preservar. Recarregue a extensão em `edge://extensions` e reabra o Protheus após atualizar.

Destino: `%USERPROFILE%\Documents\Projetos TI\ProtheusAutomations`. O helper da 7.2.24 continua em uso; as versões 7.2.25–7.2.29 não exigem recompilação do helper.

### Alteração 7.3.1

- Plano Jorge Geraldo: seletor de PDF, conferência do período e cópia para a pasta de destino, com backup da versão anterior. O original é preservado. Limite de 700 KB por PDF.
- [Atualização 7.3.1 corrigida](atualizacoes/Atualizacao_Protheus_7.3.1.zip) — requer 7.2.29. O atualizador compila o helper e executa o teste nativo de importação antes de substituir os arquivos.

### Alterações 7.2.25–7.2.29

- 7.2.25: aglutinação de pagamentos do Santander ADM por valores e quantidades exatos, sem reutilizar títulos; prévia expansível.
- 7.2.26: confirmação e ajuste da data-base no ISS; três opções iniciais marcadas por padrão.
- 7.2.27: esperas e releituras de ISS condicionadas à necessidade; limpeza da pasta exclusiva de atualização.
- 7.2.28: rejeição de rótulos como nomes e de percentuais como valores; motivo de bloqueio na conferência fiscal.
- 7.2.29: busca de fornecedores nas configurações com índice em memória, debounce e páginas de 40 registros.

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

O primeiro título do dia mantém `AAAAMMDD`; os seguintes recebem os sufixos `1`, `2` etc. A numeração considera todas as linhas de mútuo do extrato, inclusive as já baixadas, e preserva a ordem original das linhas do Excel. O programa confirma a inclusão de cada mútuo antes de iniciar o próximo. Títulos já existentes são pulados. Contas a Receber baixa somente os títulos novos, na etapa final. Números ocupados e respostas incertas bloqueiam novas ações. O limite real do campo é conferido antes do preenchimento.

A coluna DT Baixa não participa da decisão de incluir ou pular um título de Contas a Receber.

### Tentativas verificadas (7.2.21)

O motor de ações repetíveis oferece pelo menos três tentativas, com intervalo mínimo de dois segundos entre os inícios. A espera pelo resultado já conta nesse intervalo; ações que já funcionaram não recebem cliques extras. A abertura de Ctas a Receber e dos menus Incluir/Baixas também foi ajustada. Campos divergentes do mútuo são corrigidos em até três tentativas com dois segundos entre correções.

Itens de menu com marcação HTML, como `<u>I</u>ncluir`, são reconhecidos. Menus já abertos e telas em processamento são aguardados. O log registra as tentativas e, se falharem, quais opções estavam visíveis. Salvar e outras ações críticas já enviadas não são repetidos quando o resultado é incerto.

### Contas a Receber: baixa final somente dos novos (7.2.23)

A análise inicial verifica se o título existe, sem cobrar ou executar baixa dos já lançados. Inclui somente os novos e confirma cada identidade na grade. Depois de concluir as inclusões, realiza a baixa NORMAL somente dos títulos criados e confirmados nesta execução. Os antigos são preservados, mesmo sem DT Baixa.

A lista da baixa final vem das inclusões confirmadas, sem reconstruir pendências a partir da grade. Cancelamento, identidade divergente e resposta incerta interrompem a sequência sem repetir Salvar. Quando DT Baixa não é exibida, o log informa que Salvar foi enviado e a janela fechou, sem afirmar confirmação pela data.

### Preparação do ISS e limpeza (7.2.24)

A abertura do ISS mostra os arquivos necessários e a pasta de destino. Selecione a guia DAMSP em PDF e os dois CSVs NFSe_E/NFSe da inscrição 58345965, do mês completo e da mesma competência. As cópias são organizadas na pasta já usada pela rotina. O PDF recebe o nome esperado; sufixos de download como `(1)` nos nomes são aceitos. Os originais são preservados. Se houver substituição, a versão anterior fica na subpasta `Backups` do ISS. Arquivos de meses diferentes ou destinos ambíguos são rejeitados antes de copiar.

A competência pode ser escolhida entre os arquivos preparados: a rotina lê o grupo selecionado, mesmo com guias mais recentes na mesma pasta. A preparação da Prefeitura também ocorre ao começar após o filtro do Protheus.

Na conciliação, o primeiro clique para abrir `+Pagar` aguarda um segundo adicional. As tentativas seguintes conservam a validação de estado.

### Validação

Com Node.js instalado, execute `npm test` na raiz. Não há dependências para instalar.

A suíte da versão 7.2.24 reúne 161 cenários locais simulados de datas, filtros, paginação e desempenho, cancelamento, gravação, escolha de pedidos, centro de custo e conferência visual. Não substitui a validação no Protheus. A compilação e os testes nativos de cópia, substituição, rollback e limpeza são executados pelo CMD no Windows antes de alterar a instalação.

Os testes antigos `filter-selection.cjs`, `group-filters.cjs` e `header-date.cjs` dependiam das estruturas da versão 6.3.5 e foram substituídos por `filters.cjs` e `regression.cjs`. Permanecem disponíveis no histórico do Git. `performance.cjs` foi preservado.
