#!/usr/bin/env node
// Servidor de salas para motor/net/multijogador.js. Sem dependências (só Node).
//
//   node ferramentas/servidor.mjs                  só este PC: ws://127.0.0.1:8123
//   node ferramentas/servidor.mjs --rede           também a rede local (outros aparelhos)
//   node ferramentas/servidor.mjs --porta 9000
//
// O código está em motor/sem-janela/salas.js, para os projetos o poderem importar.
// Por defeito só reencaminha mensagens. Com a opção `mundo` (servidor com autoridade) corre a simulação
// de cada sala: os clientes enviam entradas e o servidor decide o que acontece (ver docs/GUIA.md, secção 15).
// Não tem contas nem palavra-passe: qualquer pessoa que chegue ao endereço entra.
// Para a Internet (ou Android) mete-o atrás de um proxy com TLS (wss://).
import { networkInterfaces } from "node:os";
import { pathToFileURL } from "node:url";
import { criarServidor } from "../motor/sem-janela/salas.js";

export { criarServidor };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const rede = args.includes("--rede");
  const i = args.indexOf("--porta");
  const porta = i >= 0 ? Number(args[i + 1]) : 8123;
  const s = await criarServidor({
    porta,
    host: rede ? "0.0.0.0" : "127.0.0.1",
    registo: (t) => console.log(t),
  });
  console.log(`Servidor de salas a correr em ws://127.0.0.1:${s.porta}`);
  if (rede) {
    for (const lista of Object.values(networkInterfaces()))
      for (const n of lista ?? [])
        if (n.family === "IPv4" && !n.internal)
          console.log(`  na rede: ws://${n.address}:${s.porta}`);
    console.log("Atenção: sem palavra-passe. Qualquer aparelho na rede pode entrar.");
  }
}
