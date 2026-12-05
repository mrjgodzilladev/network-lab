# Protocolos e limites do modelo

## Ethernet e ARP

O switch associa MAC de origem à porta de entrada, encaminha unicast conhecido e faz flooding de broadcast e unicast desconhecido para outras portas associadas e habilitadas. Portas sem enlace ficam fora do flooding. Um enlace inativo registra descarte se selecionado para saída. O diagnóstico usa união de componentes nas portas ativas e bloqueia ciclos Ethernet, pois o motor não executa STP.

O emissor resolve o MAC do vizinho no segmento local. A requisição usa broadcast e a resposta usa unicast. O roteador termina o domínio Ethernet de cada interface, e cada salto de roteamento cria um novo quadro. O ARP tem espera de 1 s virtual, sem retransmissão automática, com fila de 64 pacotes por resolução e 256 resoluções concorrentes por execução. O cache ARP expira em 60 s e a tabela MAC, em 300 s. Cada tabela guarda até 256 entradas por dispositivo, com remoção de expiradas e depois da entrada atualizada há mais tempo. [RFC 826](https://www.rfc-editor.org/rfc/rfc826)

## IPv4 e ICMP

A seleção usa rotas conectadas, estáticas e padrão da origem ou do roteador em trânsito. Entre interfaces habilitadas, vence o prefixo mais longo, seguido por preferência por rota conectada, menor métrica, ID de interface e ordem de declaração. Rotas estáticas com próximo salto fora da rede diretamente conectada ficam indisponíveis. Para uma rota remota com gateway, o ARP resolve o gateway. A recepção local ocorre antes do teste de TTL de trânsito. Cada encaminhamento IPv4 de trânsito reduz o TTL em uma unidade. [RFC 791 e atualizações](https://www.rfc-editor.org/info/rfc791/), [RFC 1812](https://www.rfc-editor.org/rfc/rfc1812), [RFC 4632](https://www.rfc-editor.org/rfc/rfc4632)

Ping envia Echo Request e conta respostas que chegam à origem no prazo. Traceroute envia sondas ICMP sequenciais com TTL de 1 até o limite, parando com Echo Reply ou Destination Unreachable. Cada sonda registra RTT, emissor e estado. Roteadores tentam emitir Time Exceeded ou Destination Unreachable de volta para a origem em falhas de trânsito suportadas. Uma falha local de rota, perdas do enlace e ausência de rota de retorno podem produzir somente eventos e timeout. O modelo omite códigos detalhados de erro, checksums, opções, fragmentação, MTU e payload serializado. A rede externa responde por destinos virtuais declarados e usa a própria configuração para devolver respostas. [RFC 792](https://www.rfc-editor.org/rfc/rfc792)

A calculadora cobre /0 a /32. Para /31 exibe dois endereços em enlaces ponto a ponto e avisa na topologia se o domínio tem mais de dois nós IPv4 habilitados. /32 representa um endereço, sem broadcast dirigido. A contagem da calculadora é matemática e inclui endereços reservados que estiverem dentro do intervalo. Os exemplos usam blocos de documentação. [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021), [RFC 1918](https://www.rfc-editor.org/rfc/rfc1918), [RFC 5737](https://www.rfc-editor.org/rfc/rfc5737)

## Links

Cada direção tem seu próprio transmissor FIFO. Um quadro em transmissão ocupa o transmissor e a configuração da fila limita apenas quadros aguardando. O motor arredonda o tempo de transmissão para cima, em microssegundos, a partir de bits divididos por Mb/s. Depois da transmissão, soma a propagação. A recepção do quadro tem 10 µs virtuais de processamento. A perda seedada de um quadro admitido consome o tempo de transmissão. O modelo usa quadros ARP de 64 bytes e quadros IPv4/ICMP de 102 bytes. O tamanho é fixo inclusive para erros ICMP. Preâmbulo, intervalo entre quadros, colisões e negociação de velocidade foram omitidos. Os resultados representam cenários virtuais.

O escopo cobre 100 dispositivos, 200 enlaces, 16 portas por dispositivo, 128 rotas por roteador, 20 sondas de ping, 30 saltos de traceroute e importação de até 1 MiB. IPv6, protocolos de roteamento dinâmico, STP, VLANs, DHCP, NAT, TCP e interfaces físicas ficam fora do modelo.

Na V2, o Routing Inspector usa o mesmo conjunto de candidatos do motor. A rota conectada ou estática com porta administrativa desabilitada aparece como indisponível. Rotas cujo próximo salto não está na sub-rede são rejeitadas da tabela de candidatos e aparecem nos diagnósticos de configuração. A resolução ARP na execução confirma se o vizinho responde naquele segmento.

A edição de enlace, porta ou rota entra em vigor no próximo início. Para testar uma falha mantendo a configuração original, duplique o projeto em Topologias e altere a cópia. Use Desfazer na cópia para restaurar a configuração do teste.

Os limites incluem também 64 projetos (inclusive arquivados), cinco revisões anteriores por projeto, 40 posições no histórico de edição, 5 mil registros por execução e três execuções recentes no inspetor. Ao atingir o teto de fila, eventos ou CPU, a execução termina com erro. O estado da sonda distingue Echo Reply, timeout, Time Exceeded e Destination Unreachable.
