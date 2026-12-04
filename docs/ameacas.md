# Modelo de ameaças

| Fronteira | Tratamento |
| --- | --- |
| Arquivo JSON não confiável | Limite de 1 MiB, análise de profundidade antes do parsing, rejeição de chaves especiais, leitura por lista explícita de propriedades e verificação de IDs e referências. |
| Nomes e anotações | Renderização como texto. A exportação SVG cria elementos de uma lista fixa e insere rótulos com `textContent`. |
| Dados de rede | IPs e MACs são valores do modelo. O motor é independente de APIs de rede do navegador e do sistema. |
| Worker | Validação de topologia e parâmetros no início. IDs de execução, filas e registros limitados, cancelamento entre lotes e recriação após falha do worker. |
| Sobrescrita de projetos | Importação com novo ID e atualização de revisão em transação de escrita. O conflito preserva o rascunho na aba de origem. |
| Dados locais | Outras páginas servidas na mesma origem podem acessar o IndexedDB. Use origem dedicada se hospedar outros projetos. Extensões, código injetado pelo host e acesso local ao perfil estão fora da fronteira do aplicativo. |

O HTML de produção contém CSP com scripts e workers da própria origem, conexões bloqueadas e objetos desabilitados. Os estilos inline são permitidos para a integração de estilos do frontend. Sirva o HTML e os assets na mesma origem com tipos MIME corretos. No host, reforce via cabeçalho `Content-Security-Policy` e inclua `frame-ancestors 'none'`, que só é eficaz por cabeçalho. Adicione `X-Content-Type-Options: nosniff`. Para aplicar uma política de conexão ao próprio worker no host, envie a CSP também na resposta do seu chunk.

O código não solicita permissões do navegador, envia telemetria ou usa scripts remotos. Os dados locais não são criptografados pelo aplicativo.
