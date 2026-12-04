# Criando uma topologia

1. Em **Workspace**, escolha **Nova topologia** e adicione um **Computador** e um **Servidor**.
2. Selecione cada nó e preencha a primeira interface com `192.0.2.10/24` e `192.0.2.20/24`, respectivamente. O formulário pede IPv4 e prefixo em campos independentes.
3. Abra **Conectar portas**, selecione uma porta livre por dispositivo e crie o enlace. A lista do inspetor oferece seleção por teclado.
4. Em **Teste de conectividade**, escolha o computador, informe `192.0.2.20` e execute o ping. O resultado mostra a proporção de respostas e o RTT por sonda.
5. No Packet Inspector, filtre ARP e ICMP para separar resolução de vizinhança e teste IPv4. Abra um registro para consultar campos e decisão.
6. Em **Topologias**, renomeie o projeto. Use **Exportar → JSON** para guardar uma cópia, e **Importar** para abrir uma cópia independente.

Para ligar redes distintas, use interfaces de roteador com uma sub-rede por enlace e configure o gateway de cada host. Para uma rede remota via outro roteador, configure uma rota em cada sentido. A aba Diagnósticos diferencia erros estáticos de descartes observados.
