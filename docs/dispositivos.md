# Dispositivos simulados

| Tipo | Papel no motor | Configuração |
| --- | --- | --- |
| Computador | Origina ping ou traceroute e responde ICMP local. | IPv4, prefixo, gateway e portas Ethernet. |
| Servidor | Atua como host ICMP e pode originar sondas. | IPv4, prefixo, gateway e portas Ethernet. |
| Switch L2 | Aprende MAC, encaminha unicast conhecido e replica broadcast e unicast desconhecido. | Portas Ethernet e estado administrativo. |
| Roteador | Termina Ethernet por interface, seleciona rotas IPv4, reduz TTL em trânsito e tenta devolver erros ICMP. | Interfaces com IPv4 e prefixo, mais rotas estáticas. |
| Rede externa | Responde por endereços virtuais declarados e aplica sua configuração de retorno. | IPv4, prefixo, gateway e lista de destinos fictícios. |

MACs são derivados da ordem das interfaces no snapshot e podem ser inspecionados nos eventos e tabelas. A máscara é derivada do prefixo. Servidor representa um host ICMP no modelo. Serviços de aplicação, firewall, edição manual de MAC e integração física ficam fora do catálogo atual.
