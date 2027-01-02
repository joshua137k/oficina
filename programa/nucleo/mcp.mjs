#!/usr/bin/env node
// O MCP da Oficina: as ferramentas para as IA criarem e mudarem jogos e apps, verem o resultado e compilarem.
// Junta as ferramentas próprias às do motor (motor_*, blender_*, vida_*) e às das animações (animar_*).
import { completarTextos } from "./textos.mjs";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { TOOLS, MOTOR, NUCLEO, OFICINA } from "./caminhos.mjs";
import { criarTerreno, erroDaEscultura } from "../../motores/GameEngine/motor/extras/terreno.js";
import * as C from "./cenas.mjs";
import { Filho } from "./filho.mjs";
import { textoDoAviso as avisoDeNo } from "../editor/ligacoes.js";
import * as P from "./projetos.mjs";
import { mudarFicheiro, textoDoAviso as avisoDeFicheiro } from "./referencias.mjs";
import { criarServidor } from "./servidor.mjs";
import { abrir, fechar, pausa } from "./ver.mjs";
import { fugasDoJogo, medirJogo } from "./medidas.mjs";
import { procurar } from "./procura.mjs";
import { reporAntes, substituir } from "./substituir.mjs";
import { arrumarProjeto, emTexto, relatorio } from "./legivel.mjs";
import { fazerMaterial } from "./imagens-do-modelo.mjs";
import { materiaisDoGlb } from "./materiais.mjs";
import { formasDoGlb } from "./formas.mjs";
import { exportarHtml } from "./exportar-html.mjs";
import { exportarProjeto } from "./exportar.mjs";
import { FERRAMENTA_DE_ANIMACAO } from "./mcp-animacao.mjs";
import { AJUDA_DO_DEPURADOR } from "./mcp-depurador.mjs";
import { verAnimacoes } from "./poses.mjs";
import { estadoDoCompilador } from "./compilador.mjs";
import { ACOES } from "./ensaios.mjs";
import { verificarProjeto } from "./verificar.mjs";
import { formatarMapaEspacial, inspecionarVista } from "./visao-espacial.mjs";
import {
  apagarEnsaio,
  correrEnsaio,
  correrTodosEnsaios,
  executarPassos,
  gravarEnsaio,
  listarEnsaios,
} from "./ensaios-jogo.mjs";
import { contextoDoProjeto, formatarContexto } from "./contexto-projeto.mjs";
import { autocorrigirProjeto, dicaDeCorrecao } from "./autocorrigir.mjs";
import {
  compararCheckpoint,
  criarCheckpoint,
  listarCheckpoints,
  restaurarCheckpoint,
} from "./checkpoints.mjs";

console.log = (...a) => console.error(...a);
const FILHOS = [
  new Filho("motor", join(MOTOR, "ferramentas", "mcp.mjs")),
  new Filho("animacoes", join(TOOLS, "animacoes-mcp", "mcp.mjs")),
];
let servidor = null;
const nucleo = async () => (servidor ??= await criarServidor({}));

const INSTRUCOES = `A Oficina é um programa para fazer jogos 3D/2D e apps (editor tipo Godot + motor + AppBuilder). Os ficheiros que mudas aparecem logo no editor aberto.

UM GUIÃO É SEMPRE ASSIM (guioes/nome.js). O import é este e mais nenhum; não há ../motor/nos/guiao.js:
import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  pronto() {}         // uma vez, quando o nó entra na cena (não se chama iniciar, init nem start)
  atualizar(dt) {}    // 60 vezes por segundo
  sair() {}           // quando o nó sai
}
Os .glb e as cenas que o guião cria a meio do jogo vão em «static precarregar = ["recursos/x.glb"]».

ANTES DE ESCREVER CÓDIGO, usa o que a engine já tem: procura o nó em oficina_tipos (e, na skill «oficina», em programar/reutilizar.md). Teclado é this.input, esperar é this.esperar, câmara que segue é o nó Camara ou Camara2D, o ponto do tabuleiro onde se clicou é camara.ecraParaPlanoY(x, y, altura), inimigo é o nó Inimigo ou Inimigo2D. Só escreves código para o que é próprio do jogo.

Como fazer um jogo com cenas:
1. oficina_guia (sem argumentos), depois oficina_projetos. Projeto existente: começa SEMPRE por oficina_contexto (dá-te cenas, notas da IA, guiões, recursos, ensaios, checkpoints e saúde num só pedido). Projeto novo: oficina_criar (tipo "jogo" ou "jogo2d").
2. Uma cena é um ficheiro cenas/*.cena.json com uma árvore de nós. Lê com oficina_cena e muda com oficina_cena_mudar (valida tudo). Escreve uma propriedade «nota» curta nos nós importantes (aparece no topo do Inspetor para o humano perceber o que fizeste). Antes de alterações grandes, cria um ponto de restauro com oficina_checkpoint (acao:"criar"). Os tipos de nó e as propriedades estão em oficina_tipos (com «projeto», também os nós próprios dele).
3. O comportamento vai em guiões: guioes/*.js com «export default class extends Guiao». Escreve-os com as tuas ferramentas de ficheiros.
   CÓDIGO LEGÍVEL É OBRIGATÓRIO: quem faz o jogo lê-o e muda-o. Uma instrução por linha, indentado, nomes inteiros em português, tipos em JSDoc (@type, @param, @returns), campos no cimo da classe, o que se afina em «static propriedades», funções até 60 linhas, um bloco /** */ por cima de cada função a dizer o que faz e nenhum comentário dentro das funções (vale para o que crias e para o que editas). Regras e exemplo em oficina_guia, «Código que se lê». No fim corre oficina_codigo: só está pronto com «Nada a dizer» nos teus ficheiros.
4. Vê o que fizeste e testa: oficina_ver (com de:"grade" ou vistas:[...] para vários ângulos de uma vez, etiquetas:true, colisoes:true, espacial:true, ou camara:{de,para}), oficina_espaco (posições, caixas AABB e alertas de objetos a flutuar/sobrepostos sem gastar imagem), oficina_jogar (passos + afirmar/afirmarIgual/afirmarExiste/afirmarSemErros/afirmarFps/esperarAte/segurar/rato, podendo gravar diretamente em ensaios/*.json com guardarEnsaio) e oficina_ensaios (corre os ensaios/*.json gravados, que também o humano pode correr num clique no editor e são excluídos da exportação final). Usa oficina_verificar (e oficina_corrigir para arrumar precarregar/código/cenas). Não digas que está pronto sem 0 erros na consola.
5. Procura com oficina_procurar antes de mudar nomes. Para trocar um texto em todo o projeto há oficina_substituir (mostra primeiro, e desfaz-se). A água de um jogo é o nó Agua; o Liquido (gotas) é pesado, só para um pormenor ou uma simulação. Os guiões importam «../motor/…», mas um projeto não tem essa pasta: o motor é o da Oficina, e junta-se ao exportar e ao compilar. Não a cries. Orçamento para telemóvel: 300 mil triângulos e 150 chamadas. Mudar a cor ou a textura de uma parte de um .glb: propriedade materiais do Modelo, da Dispersao ou da Multidao, sem Blender. Muitos inimigos (50 a 15 000): nó Multidao, não muitos Inimigo. Inimigos e multidões que saltam buracos ou caem de beiras: Navegacao com saltar, cair e trepar. Escadas de mão, para o jogador e para os inimigos: nó Escada. Dois a quatro jogadores com o ecrã dividido: uma Camara por jogador, com «jogador» 1 a 4 (e «jogador» no Personagem e no Ecra dos letreiros). Um mapa ou retrovisor num canto: outra Camara com «canto». Pés que assentam em rampas e degraus: nó PesNoChao dentro do Modelo; uma mão que agarra: MaoAgarra; a cabeça que olha: OlharPara. Um corpo que cai ao morrer: Ragdoll. A animação a levar a personagem: andaPelaAnimacao no Modelo. Muitas partículas: Particulas com naPlaca. Água que cai, escorre e enche (tanque, torneira, inundação): nó Liquido; um lago ou mar: nó Agua. Contas pesadas num jogo de PC: jogo.calculo() (WebGPU; null onde não há).
6. Compilar: oficina_compilar. Uma pasta completa, com o motor, que corre e compila sem a Oficina: oficina_exportar. Para testar o .exe/.apk a sério: oficina_testar. Se a compilação falhar sem razão aparente: oficina_compilador.
Como fazer uma app (gestão, formulários, listas, ferramentas) em vez de um jogo: lê oficina_guia com tema "apps". Começa por oficina_criar com o tipo "app-gestao" se ela guarda registos; os dados vão em SQLite com AppBridge.db(). Experimenta-a com oficina_jogar: {clicar:"texto do botão"} e {escrever:{campo:"rótulo",texto:"…"}}.
Pergunta antes o que o utilizador ainda não disse: onde se joga, o estilo visual, e se há uma referência. Diz sempre o que testaste e o que não testaste.
Para jogos em código (sem cenas), animais, plantas, Blender e animações há as ferramentas motor_*, vida_*, blender_* e animar_*.`;

const proj = {
  projeto: { type: "string", description: "Nome da pasta do projeto, id ou caminho absoluto" },
};
const cenaP = {
  cena: { type: "string", description: "ex.: cenas/principal.cena.json. Vazio: a cena principal" },
};
const principal = (p) => {
  try {
    return JSON.parse(P.ler(p, "projeto.json").texto).cenaPrincipal;
  } catch {
    throw new P.Erro(
      "este projeto não tem cenas (não há projeto.json). Usa o código e motor_guia.",
    );
  }
};
const texto = (t) => ({
  type: "text",
  text: typeof t === "string" ? t : JSON.stringify(t, null, 1),
});
const imagem = (b) => ({ type: "image", data: b.toString("base64"), mimeType: "image/png" });
const consola = (l) => {
  const m = l.filter((c) => c.tipo !== "info" && !/favicon/.test(c.texto));
  return m.length
    ? "Consola:\n" +
        m
          .slice(0, 25)
          .map(
            (c) =>
              `[${c.tipo}] ${c.texto.replace(/http:\/\/[pv]-\w+\.localhost:\d+\/[\w-]+\/(p\/\w+\/)?/g, "").slice(0, 600)}`,
          )
          .join("\n")
    : "Consola: 0 erros.";
};

/** Um módulo do projeto que nunca acaba prendia também a página: é melhor dizê-lo logo. */
const semPresos = async (p) => {
  const T = await C.tiposDe(p);
  if (T.preso) throw new P.Erro("não abri a página, porque ficava presa: " + T.avisos.join("; "));
  return T;
};

const F = {
  oficina_guia: {
    d: "Como funciona a Oficina. Sem tema: cenas, nós, guiões, sinais, instâncias (lê antes de criar ou mudar um jogo com cenas). Com tema \"apps\": fazer uma app com ecrãs, tabelas, formulários e base de dados, e testá-la.",
    p: { tema: { type: "string", enum: ["jogos", "apps"] } },
    f: (a) => {
      if (a.tema === "apps") return [texto(readFileSync(join(NUCLEO, "guia-apps.md"), "utf8"))];
      const g = readFileSync(join(MOTOR, "docs", "GUIA.md"), "utf8");
      const i = g.search(/^## .*Cenas/m);
      return [
        texto(INSTRUCOES),
        ...(i >= 0
          ? [
              texto(
                g.slice(
                  i,
                  g.slice(i + 5).search(/^## /m) > 0
                    ? i + 5 + g.slice(i + 5).search(/^## /m)
                    : undefined,
                ),
              ),
            ]
          : []),
      ];
    },
  },
  oficina_projetos: {
    d: "Os projetos que existem (jogos e apps), com a pasta de cada um.",
    p: {},
    f: () =>
      P.listar()
        .map((p) => `${basename(p.pasta)}  (${p.tipo}) «${p.nome}» ${p.versao}  ${p.pasta}`)
        .join("\n"),
  },
  oficina_criar: {
    d: "Cria um projeto. tipo: jogo (3D com cenas, o normal), jogo2d (2D com cenas e editor), jogo-3d ou jogo-2d (só código), app (HTML/CSS/JS, quase vazia), app-gestao (HTML/CSS/JS com menu, tabela, ficha, formulário validado e SQLite; o exemplo é o stock de uma loja), app-rust, simulacao (parâmetros, gráficos, três malhas, sorteio, medidas e CSV; o estudo escreve-se em estudo.js; instruções em motores/Simulacao/README.md).",
    p: {
      nome: { type: "string" },
      tipo: {
        type: "string",
        enum: ["jogo", "jogo2d", "jogo-3d", "jogo-2d", "app", "app-gestao", "app-rust", "simulacao"],
      },
      fisica: {
        type: "string",
        enum: ["jogo", "real", "preciso"],
        description:
          "jogo: Rapier, rápido (o normal). real: a física da Oficina em tempo real, mais exata e cerca de 15 vezes mais pesada. preciso: contacto duro, para simulação com poucos corpos. Com real ou preciso, a gravidade nasce a 9,81 em vez de 20",
      },
      vida: {
        type: "boolean",
        description: "Junta a biblioteca VIDA e o nó Habitat (animais, plantas, clima)",
      },
      toque: {
        type: "boolean",
        description:
          "Só em jogo e jogo2d. false: sem alavanca nem botão de saltar nos ecrãs de toque, para jogos de tabuleiro, de estratégia ou de clicar. Por omissão true",
      },
      pasta: { type: "string", description: "Pasta absoluta. Vazio: Desktop/OficinaProjetos/<nome>" },
    },
    r: ["nome"],
    f: (a) => {
      const p = P.criar(a);
      return (
        `Criado em ${p.pasta}\n` +
        P.ficheiros(p)
          .filter((f) => !f.pasta && !f.caminho.startsWith("backoffice/"))
          .map((f) => f.caminho)
          .join("\n")
      );
    },
  },
  oficina_tipos: {
    d: "Os tipos de nó e as suas propriedades. Com «tipo», só esse, com tudo. Com «projeto», também os nós próprios desse projeto (os que os «modulos» do projeto.json registam).",
    p: {
      tipo: { type: "string" },
      projeto: {
        ...proj.projeto,
        description: proj.projeto.description + ". Vazio: só os tipos do motor",
      },
    },
    f: async (a) => {
      if (a.projeto) {
        const T = await C.tiposDe(P.achar(a.projeto));
        return C.guiaDosTipos(a.tipo || null, T) + C.avisoDe(T);
      }
      try {
        return C.guiaDosTipos(a.tipo || null);
      } catch (e) {
        throw new P.Erro(e.message + ". Se é um nó próprio de um projeto, diz também «projeto».");
      }
    },
  },
  oficina_cena: {
    d: "Mostra a árvore de uma cena, com propriedades, grupos, guiões e ligações.",
    p: { ...proj, ...cenaP, no: { type: "string", description: "Só este nó, ex.: Moedas/Moeda1" } },
    r: ["projeto"],
    f: (a) => {
      const p = P.achar(a.projeto);
      const f = a.cena || principal(p);
      const { cena } = C.lerCena(p, f);
      return `${f}\n${C.desenhar(C.achar(cena, a.no).no, "", !!a.no)}\n\nCenas do projeto: ${P.ficheiros(
        p,
      )
        .filter((x) => x.caminho.endsWith(".cena.json"))
        .map((x) => x.caminho)
        .join(", ")}`;
    },
  },
  oficina_cena_mudar: {
    d: "Muda uma cena (tudo ou nada; valida tipos e propriedades). Operações: {op:'juntar',pai:'',no:{tipo|cena,nome,props,grupos,guiao:{ficheiro,props},ligacoes:[{sinal,para,metodo}],filhos}}, {op:'definir',no,props,nome,grupos,guiao}, {op:'animar',no,animacao:'abrir',dados:{duracao,ciclo:'nao'|'repete'|'vaivem',pistas:[{no:'../Porta',prop:'pos',chaves:[{t:0,v:[0,0,0],c:'suave'},{t:1,v:[0,3,0]}]}]}} (num Animador; dados:null tira), {op:'apagar',no}, {op:'mover',no,pai,indice} (mudar o nome ou o sítio acerta os caminhos que apontam para o nó, em todas as cenas, e diz que guiões falam dele), {op:'duplicar',no,nome,props}, {op:'ligar'|'desligar',no,sinal,para,metodo}, {op:'repor',no}. Uma cópia de outra cena (nó com cena) pode ser diferente por dentro sem mudar o original: definir, ligar e desligar aceitam um nó lá de dentro ('Casa2/Corpo/Porta'), e repor volta a pô-lo como na cena dele. Caminhos a partir da raiz: '' é a raiz, 'Moedas/Moeda1'. rot em graus, cores '#rrggbb'.",
    p: {
      ...proj,
      ...cenaP,
      operacoes: { type: "array", items: { type: "object" } },
      criar: { type: "boolean", description: "Cria a cena se não existir (raiz No3D)" },
    },
    r: ["projeto", "operacoes"],
    f: async (a) => {
      const p = P.achar(a.projeto);
      const f = a.cena || principal(p);
      const T = await C.tiposDe(p);
      let c;
      try {
        c = C.lerCena(p, f);
      } catch (e) {
        if (e.codigo !== 404 || !a.criar) throw e;
        if (!f.endsWith(".cena.json")) throw new P.Erro("o nome tem de acabar em .cena.json");
        let raizTipo = "No3D";
        try {
          if (JSON.parse(P.ler(p, "projeto.json").texto).modo === "2d") raizTipo = "No2D";
        } catch {
          /* mantém No3D */
        }
        c = { cena: { formato: 1, raiz: { tipo: raizTipo, nome: basename(f, ".cena.json") } } };
      }
      const saber = C.saberDoProjeto(p, f);
      const { cena, feitos, avisos, antes, depois } = C.mudar(c.cena, a.operacoes, T, saber);
      const falta = new Set();
      (function ver(n) {
        for (const x of [
          n.cena,
          n.guiao?.ficheiro,
          n.props?.ficheiro,
          n.props?.textura,
          n.props?.shader,
        ])
          if (x && !existsSync(P.dentro(p, x))) falta.add(x);
        Object.values(n.mudancas ?? {}).forEach(ver);
        n.filhos?.forEach(ver);
      })(cena.raiz);
      C.gravarCena(p, f, cena, c.marca);
      const o = C.acertarOutras(p, f, antes, depois, T, saber);
      const porVer = [...avisos, ...o.avisos].map(avisoDeNo);
      const ligacoes =
        (o.mudadas.length ? `\nAcertei também os caminhos em: ${o.mudadas.join(", ")}.` : "") +
        (porVer.length ? `\nVÊ ESTES CAMINHOS:\n${porVer.join("\n")}` : "") +
        (o.guioes.length
          ? `\nESTES GUIÕES FALAM DO NOME ANTIGO (não os mudei):\n${o.guioes.map(avisoDeFicheiro).join("\n")}`
          : "");
      return `${f}: ${feitos.join("; ")}.${ligacoes}${falta.size ? "\nATENÇÃO, faltam estes ficheiros: " + [...falta].join(", ") : ""}${C.avisoDe(T)}`;
    },
  },
  oficina_terreno: {
    d: "Esculpe e pinta um nó Terreno, ou mostra o relevo dele (sem «pinceladas»). Cada pincelada: {modo:'subir'|'descer'|'alisar'|'aplanar'|'rugoso'|'pintar'|'repor', x, z, raio, forca, suave:0..1, ate:[x,z], alvo, alvoAte, tinta:'areia'|'relva'|'mata'|'rocha'|'neve'|'fundo'|'#rrggbb'}. x e z em metros a partir do centro do terreno. forca: metros em subir, descer e rugoso; 0 a 1 nos outros. «ate» faz um traço: um rio é {modo:'descer',x,z,ate,raio:4,forca:3}; uma estrada é aplanar com ate e depois pintar com ate. Ordem boa: subir e descer, rugoso, alisar, aplanar onde se constrói, pintar. Fica num ficheiro .terreno.json. Vê depois com oficina_ver.",
    p: {
      ...proj,
      ...cenaP,
      no: {
        type: "string",
        description: "O nó Terreno, ex.: Mundo/Chao. Vazio: o primeiro da cena",
      },
      pinceladas: { type: "array", items: { type: "object" } },
      limpar: { type: "boolean", description: "Tira primeiro tudo o que foi esculpido e pintado" },
    },
    r: ["projeto"],
    f: async (a) => {
      const p = P.achar(a.projeto);
      const f = a.cena || principal(p);
      const { cena, marca } = C.lerCena(p, f);
      const eTerreno = (n) => n.tipo === "Terreno";
      let caminho = a.no ?? "";
      let n = a.no ? C.achar(cena, a.no).no : null;
      if (!a.no)
        (function ver(x, c) {
          if (n) return;
          if (eTerreno(x)) {
            n = x;
            caminho = c;
            return;
          }
          for (const y of x.filhos ?? []) ver(y, c ? c + "/" + y.nome : y.nome);
        })(cena.raiz, "");
      if (!n || !eTerreno(n))
        throw new P.Erro(
          a.no
            ? `«${a.no}» não é um Terreno`
            : `${f} não tem nenhum nó Terreno. Junta um com oficina_cena_mudar`,
        );
      const T = C.DO_MOTOR.tipos.get("Terreno").props;
      const v = (k) => n.props?.[k] ?? T[k].valor;
      const base = {
        tamanho: v("tamanho"),
        divisoes: Math.round(v("divisoes")),
        semente: v("semente"),
        altura: v("altura"),
        escala: v("relevo"),
        ilha: v("ilha"),
      };
      let fich = n.props?.escultura ?? "";
      let era = null;
      let marcaE;
      if (fich) {
        const r = P.ler(p, fich);
        era = JSON.parse(r.texto);
        marcaE = r.marca;
        const mal = erroDaEscultura(era);
        if (mal) throw new P.Erro(`${fich}: ${mal}`);
      }
      const t = criarTerreno({ ...base, escultura: a.limpar ? null : era });
      const feitas = [];
      for (const [i, q] of (a.pinceladas ?? []).entries()) {
        const { x, z, ...o } = q ?? {};
        try {
          if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error("faltam x e z");
          feitas.push(t.esculpir(x, z, { ...o, ocultador: false }) ? 1 : 0);
        } catch (e) {
          throw new P.Erro(`pincelada ${i + 1}: ${e.message}. Não gravei nada.`);
        }
      }
      let nota = "";
      if (a.pinceladas?.length || a.limpar) {
        if (!fich) {
          const b = "recursos/" + (n.nome.replace(/[\\/:*?"<>|]/g, "").toLowerCase() || "terreno");
          fich = b + ".terreno.json";
          for (let i = 2; existsSync(P.dentro(p, fich)); i++) fich = `${b}${i}.terreno.json`;
        }
        P.gravar(p, fich, JSON.stringify(t.lerEscultura()) + "\n", marcaE);
        if (n.props?.escultura !== fich) {
          n.props = { ...n.props, escultura: fich };
          C.gravarCena(p, f, cena, marca);
        }
        const nada = feitas.flatMap((k, i) => (k ? [] : [i + 1]));
        nota = `Gravei ${fich}: ${feitas.length} pinceladas.${nada.length ? ` Não mudaram nada (fora do terreno?): ${nada.join(", ")}.` : ""}\n`;
      }
      const L = 13;
      const m = base.tamanho / 2;
      const em = (i) => -m + (i / (L - 1)) * base.tamanho;
      let baixo = Infinity;
      let alto = -Infinity;
      for (const h of t.alturas) {
        baixo = Math.min(baixo, h);
        alto = Math.max(alto, h);
      }
      const linhas = Array.from(
        { length: L },
        (_, j) =>
          `${em(j).toFixed(0).padStart(6)} |` +
          Array.from({ length: L }, (_, i) => {
            const c = t.chaoEm(em(i), em(j));
            return t.alturaEm(em(i), em(j)).toFixed(1).padStart(6) + (c[0] === "#" ? "*" : c[0]);
          }).join(""),
      );
      const mexido = ["pos", "rot", "escala"].filter(
        (k) =>
          n.props?.[k] && JSON.stringify(n.props[k]) !== (k === "escala" ? "[1,1,1]" : "[0,0,0]"),
      );
      return `${nota}«${caminho || n.nome}» em ${f}: ${base.tamanho} × ${base.tamanho} m, ${base.divisoes} divisões, alturas de ${baixo.toFixed(1)} a ${alto.toFixed(1)} m. O mar é y = 0.${mexido.length ? ` ATENÇÃO: o nó tem ${mexido.join(" e ")}; estas coordenadas são as do terreno, antes disso.` : ""}\nAlturas (colunas: x; linhas: z). Letra: a areia, r relva ou rocha, m mata, n neve, f fundo, * cor pintada.\n   z\\x |${Array.from({ length: L }, (_, i) => em(i).toFixed(0).padStart(6) + " ").join("")}\n${linhas.join("\n")}`;
    },
  },
  oficina_ficheiro_mudar: {
    d: "Muda o nome ou o sítio de um ficheiro ou pasta do projeto (modelos, sons, guiões, cenas). Acerta as cenas, o projeto.json e o app.json, e diz em que linhas do código ainda está o nome antigo. Usa isto em vez de mover o ficheiro à mão.",
    p: {
      ...proj,
      de: { type: "string", description: "ex.: recursos/robo.glb" },
      para: { type: "string", description: "ex.: recursos/modelos/robo.glb" },
    },
    r: ["projeto", "de", "para"],
    f: (a) => {
      const r = mudarFicheiro(P.achar(a.projeto), a.de, a.para);
      return `Mudei ${a.de} para ${a.para}.${r.mudados.length ? `\nAcertei: ${r.mudados.map((m) => `${m.caminho} (${m.vezes})`).join(", ")}.` : "\nNenhuma cena o usava."}${r.avisos.length ? `\nFALTA MUDAR NO CÓDIGO (não lhe mexi):\n${r.avisos.map(avisoDeFicheiro).join("\n")}` : ""}`;
    },
  },
  oficina_animacao: FERRAMENTA_DE_ANIMACAO,
  oficina_contexto: {
    d: "Devolve num único pedido o mapa completo do projeto para uma IA trabalhar sem adivinhar: projeto.json, todas as cenas, notas deixadas nos nós, guiões (métodos e precarregar), recursos, ensaios/*.json e último resultado, checkpoints recentes e saúde (erros/avisos/otimização). Usa no início de qualquer tarefa num projeto existente.",
    p: {
      ...proj,
      detalhe: {
        type: "string",
        enum: ["resumo", "completo"],
        description: "resumo (omissão, compacto) ou completo (inclui a árvore completa de cada cena)",
      },
    },
    r: ["projeto"],
    f: async (a) => {
      const ctx = await contextoDoProjeto(P.achar(a.projeto), { detalhe: a.detalhe || "resumo" });
      return formatarContexto(ctx, a.detalhe || "resumo");
    },
  },
  oficina_espaco: {
    d: "Lê o mapa geométrico 3D/2D da cena sem imagem (rápido e leve em tokens): posições no mundo, caixas AABB (min/max/tamanho), altura acima do chão/terreno, distância e visibilidade na câmara ativa, colisores, notas e alertas automáticos de nós a flutuar, sobrepostos ou fora da câmara.",
    p: {
      ...proj,
      ...cenaP,
      no: { type: "string", description: "Filtra por caminho ou nome de nó" },
      pertoDe: {
        type: "object",
        description: "{ pos: [x, y, z], raio: metros } — devolve só os nós dentro deste raio, ordenados por distância",
      },
      limite: { type: "number", description: "Máximo de nós na tabela (por omissão 80)" },
    },
    r: ["projeto"],
    f: async (a) => {
      const s = await nucleo();
      const p = P.achar(a.projeto);
      const f = a.cena || principal(p);
      const { cena } = C.lerCena(p, f);
      await semPresos(p);
      const res = await inspecionarVista(s, p, cena, {
        semImagem: true,
        filtroNo: a.no || null,
        pertoDe: a.pertoDe || null,
        limite: a.limite ?? 80,
      });
      return `${f}\n${formatarMapaEspacial(res.mapa)}\n${consola(res.consola)}`;
    },
  },
  oficina_ver: {
    d: "Imagem (ou várias imagens) de uma cena no editor, sem a correr. de: frente, direita, cima, tras, esquerda, perspetiva, camara (a câmara ativa do jogo) ou grade (4 vistas de uma vez: perspetiva, cima, frente e camara). Também aceita vistas:[\"perspetiva\",\"cima\",...] ou camara:{de:[x,y,z],para:[x,y,z]} para qualquer ângulo livre. etiquetas:true escreve o nome dos nós na imagem; colisoes:true desenha todos os colisores; espacial:true junta a tabela de caixas AABB e alertas de flutuação/sobreposição. no: foca este nó. isolar: mostra só «no». animacao: pose num instante de Animador ou Modelo. modo: completo, textura, solido ou arame. sem: partes desligadas. aparelho: para cenas de interface (Ecra).",
    p: {
      ...proj,
      ...cenaP,
      animacao: {
        type: "object",
        description: "{ no: o Animador ou o Modelo, nome: a animação, t: segundos }",
      },
      de: { type: "string" },
      vistas: {
        type: "array",
        items: { type: "string" },
        description: "Lista até 4 vistas a devolver de uma vez, ex.: ['perspetiva', 'cima', 'camara']",
      },
      camara: {
        type: "object",
        description: "Ponto de vista livre 3D: { de: [x, y, z], para: [x, y, z] }",
      },
      etiquetas: { type: "boolean", description: "Desenha etiquetas com o nome dos nós sobre a imagem" },
      colisoes: { type: "boolean", description: "Desenha todas as formas de colisão na vista" },
      espacial: { type: "boolean", description: "Junta o mapa espacial (posições, AABBs e alertas) à resposta" },
      no: { type: "string" },
      modo: { type: "string", enum: ["completo", "textura", "solido", "arame"] },
      sem: {
        type: "array",
        items: {
          type: "string",
          enum: ["sombras", "nevoa", "particulas", "acabamento", "luzes", "interface"],
        },
      },
      aparelho: {
        type: "string",
        enum: ["pc", "deitado", "alto", "tablet", "todos"],
        description:
          "Só nas cenas de interface (raiz Ecra): o tamanho em que se vê. todos: os quatro lado a lado",
      },
      isolar: {
        type: "boolean",
        description: "Só o nó de «no» (com outras peças à frente, é a maneira de o ver)",
      },
      largura: { type: "number" },
      altura: { type: "number" },
    },
    r: ["projeto"],
    f: async (a) => {
      const s = await nucleo();
      const p = P.achar(a.projeto);
      const f = a.cena || principal(p);
      const { cena } = C.lerCena(p, f);
      if (a.isolar && !a.no) throw new P.Erro("para isolar, diz também o nó em «no»");
      // caminho multi-vista / câmara livre / etiquetas / mapa espacial (quando não é pose de animação nem cena Ecra com aparelho)
      const usarAvancado =
        !a.animacao &&
        !a.aparelho &&
        (a.de === "grade" ||
          (Array.isArray(a.vistas) && a.vistas.length > 0) ||
          !!a.camara ||
          !!a.etiquetas ||
          !!a.colisoes ||
          !!a.espacial);
      if (usarAvancado) {
        await semPresos(p);
        const res = await inspecionarVista(s, p, cena, a);
        const e = res.estatisticas;
        const avisosVista = res.capturas
          .filter((c) => c.aviso)
          .map((c) => c.aviso)
          .join("\n");
        const cab = e
          ? `${f}: ${e.nos} nós, ${e.triangulos ?? e.sprites ?? 0} ${e.triangulos !== undefined ? "triângulos" : "sprites"}, ${e.chamadas} chamadas.`
          : `${f}: vista não abriu.`;
        const rotulos = res.capturas.length > 1 ? `\nVistas (${res.capturas.length}): ${res.capturas.map((c) => c.rotulo).join(" · ")}` : "";
        const linhasTexto = [
          cab + rotulos,
          res.falhas.length ? "Faltam: " + res.falhas.map((x) => x.erro).join("; ") : "",
          avisosVista,
          res.mapa ? "\n" + formatarMapaEspacial(res.mapa) : "",
          consola(res.consola),
        ]
          .filter(Boolean)
          .join("\n");
        return [...res.capturas.map((c) => imagem(c.imagem)), texto(linhasTexto)];
      }
      const an = a.animacao;
      const dono = an ? C.achar(cena, an.no).no : null;
      const eModelo = dono?.tipo === "Modelo";
      if (an) {
        const { animacoes = {} } = eModelo
          ? await verAnimacoes(p, dono.props?.ficheiro)
          : (dono.props ?? {});
        if (!Object.hasOwn(animacoes, an.nome))
          throw new P.Erro(
            `«${an.no}» não tem a animação «${an.nome}». Há: ${Object.keys(animacoes).join(", ") || "nenhuma"}`,
          );
      }
      await semPresos(p);
      let i = 1;
      (function n(x) {
        x._id = i++;
        x.filhos?.forEach(n);
      })(cena.raiz);
      const id = a.no ? C.achar(cena, a.no).no._id : null;
      const g = await abrir(s.enderecoDaVista(p), {
        largura: Math.min(1920, a.largura || 1100),
        altura: Math.min(1200, a.altura || 700),
      });
      try {
        if (!(await g.ate("!!window.vista", 25000)))
          return [texto("A vista não abriu.\n" + consola(g.consola)), imagem(await g.imagem())];
        const falhas = await g.avaliar(`vista.montar(${JSON.stringify(cena.raiz)})`);
        const lado = { frente: "z", direita: "x", cima: "y", tras: "-z", esquerda: "-x" }[a.de];
        const cam = a.de === "camara" ? (C.camaraDoJogo(cena.raiz)?._id ?? null) : null;
        const semCamara =
          a.de === "camara" && !cam
            ? "\nEsta cena não tem nenhuma Camara (ou está dentro de outra cena): vê-se pela câmara do editor."
            : "";
        if (eModelo)
          await g.avaliar(
            `void (vista.poses("abrir", ${dono._id}, ${JSON.stringify(an.nome)}, 1), vista.poses("irPara", ${+an.t || 0}, false))`,
          );
        const visto =
          an && !eModelo
            ? await g.avaliar(
                `vista.instante(${dono._id}, ${JSON.stringify(an.nome)}, ${+an.t || 0})`,
              )
            : null;
        const faltam = (visto?.falta ?? []).flatMap((x, k) => (x ? [k + 1] : []));
        if (
          a.aparelho &&
          !(await g.avaliar(
            `vista.aparelho(${JSON.stringify(a.aparelho === "todos" ? { todos: true } : { qual: a.aparelho })})`,
          ))
        )
          throw new P.Erro(
            `«aparelho» só serve em cenas de interface: a raiz de ${f} é ${cena.raiz.tipo}`,
          );
        if (a.modo || a.sem)
          await g.avaliar(`vista.verComo(${JSON.stringify({ modo: a.modo, sem: a.sem })})`);
        await g.avaliar(
          `(async () => { ${a.isolar ? `vista.isolar(${id});` : id ? `vista.escolher([${id}]);` : ""} ${lado ? `vista.lado("${lado}");` : ""} await vista.assentar(${id}); ${cam ? `vista.pelaCamara(${cam});` : ""} })()`,
        );
        await pausa(900);
        const e = await g.avaliar("vista.estatisticas()");
        if (await g.avaliar("!!vista.aparelho()"))
          return [
            imagem(await g.imagem()),
            texto(
              `${f}: cena de interface, ${e.nos} nós.${falhas.length ? "\nFaltam: " + falhas.map((x) => x.erro).join("; ") : ""}\n${consola(g.consola)}`,
            ),
          ];
        return [
          imagem(await g.imagem()),
          texto(
            `${f}: ${e.nos} nós, ${e.triangulos} triângulos, ${e.chamadas} chamadas${a.modo && a.modo !== "completo" ? ` no modo ${a.modo} (o jogo gasta mais)` : ""}.${a.isolar ? ` Só se vê «${a.no}»: os triângulos e as chamadas são os dele.` : ""}${an ? `\nInstante ${+an.t || 0} s da animação «${an.nome}».${faltam.length ? ` Pistas sem nó ou sem propriedade: ${faltam.join(", ")}.` : ""}` : ""}${falhas.length ? "\nFaltam: " + falhas.map((x) => x.erro).join("; ") : ""}${semCamara}\n${consola(g.consola)}`,
          ),
        ];
      } finally {
        await g.fechar();
      }
    },
  },
  oficina_jogar: {
    d: "Corre um jogo ou app sem janela e devolve imagem, consola, asserções e números. passos (por ordem): {tecla:'KeyW',ms:800}, {segurar:['KeyW','Space'],ms:500}, {esperar:500}, {esperarAte:'expr JS',limiteMs:5000}, {toque:[x,y]}, {rato:{de:[x1,y1],para:[x2,y2],ms:250}}, {clicar:'Novo artigo'}, {escrever:{campo:'Nome',texto:'Café'}}, {js:'expr'}, {afirmar:'expr',nome:'...'}, {afirmarIgual:'expr',esperado:1,tolerancia:0.1}, {afirmarExiste:'Jogador'}, {afirmarSemErros:true}, {afirmarFps:25}, {afirmarOrcamento:{triangulos:300000,chamadas:150,msCpu:16.6}}, {foto:true|'rotulo'}. Também aceita ensaio:'ensaios/nome.json' para correr um ensaio gravado, ou guardarEnsaio:{nome,descricao,ficheiro?} para gravar os passos em ensaios/*.json. " + AJUDA_DO_DEPURADOR,
    p: {
      ...proj,
      cena: { type: "string", description: "Só esta cena. Vazio: a principal" },
      ensaio: { type: "string", description: "Corre um ensaio gravado em ensaios/*.json (ex.: ensaios/movimento.json)" },
      guardarEnsaio: {
        type: "object",
        description: "{ nome, descricao?, ficheiro? } — grava estes passos em ensaios/*.json para correr depois e no editor",
      },
      servidor: {
        type: "boolean",
        description:
          "Corre também o servidor do projeto (campo «servidor» do projeto.json). Só se o utilizador já o confirmou no editor, em Abrir",
      },
      passos: { type: "array", items: { type: "object" } },
      aparelho: { type: "string", enum: ["pc", "telemovel", "telemovel-deitado"] },
    },
    r: ["projeto"],
    f: async (a) => {
      const s = await nucleo();
      const p = P.achar(a.projeto);
      let salvo = null;
      if (a.guardarEnsaio && Array.isArray(a.passos) && a.passos.length) {
        salvo = gravarEnsaio(p, a.guardarEnsaio.ficheiro || a.guardarEnsaio.nome || "ensaio", {
          nome: a.guardarEnsaio.nome || "Ensaio",
          descricao: a.guardarEnsaio.descricao || "",
          cena: a.cena || "",
          aparelho: a.aparelho || "pc",
          servidor: !!a.servidor,
          passos: a.passos,
        });
      }
      const res = a.ensaio
        ? await correrEnsaio(s, p, a.ensaio)
        : salvo
          ? await correrEnsaio(s, p, salvo.caminho)
          : await executarPassos(s, p, {
              cena: a.cena,
              aparelho: a.aparelho ?? "pc",
              servidor: !!a.servidor,
              passos: a.passos ?? [],
            });
      const n = res.metricas;
      const linhasResumo = [];
      if (salvo) linhasResumo.push(`Ensaio gravado em ${salvo.caminho}.`);
      if (res.afirmacoes.length) {
        linhasResumo.push(
          `Asserções: ${res.ok ? "PASSOU" : "FALHOU"} (${res.passou} certas, ${res.falhou} falhadas, ${res.duracaoMs} ms):`,
          ...res.afirmacoes.map((af) => `  [${af.passou ? "OK" : "FALHOU"}] ${af.nome} (${af.detalhe})`),
        );
      }
      if (n) {
        const contagem =
          n.triangulos !== undefined ? `${n.triangulos} triângulos` : `${n.sprites ?? 0} sprites`;
        linhasResumo.push(
          `Neste PC: ${n.fps} fps, ${contagem}, ${n.chamadas} chamadas, ${n.erros} erros no jogo.`,
        );
        const pt = n.partes;
        linhasResumo.push(
          `Tempos: CPU ${n.msCpu} ms (5% piores ${n.piores5} ms, máx ${n.maximo} ms) · lógica ${pt.logica} · física ${pt.fisica} · níveis ${pt.niveis} · tapados ${pt.tapados} · sombras ${pt.sombras} · lotes ${pt.lotes} · acabamento ${pt.acabamento}`,
        );
        if (n.materiais?.length) {
          linhasResumo.push(
            `Mais pesados (materiais): ${n.materiais.map((m) => `${m.nome} (${m.triangulos} tri, ${m.chamadas} ch)`).join(", ")}`,
          );
        }
        if (n.triangulos > 300000 || n.chamadas > 150) {
          linhasResumo.push(
            `Aviso orçamento telemóvel: ${n.triangulos} triângulos (limite 300 000) e ${n.chamadas} chamadas (limite 150).`,
          );
        }
        if (n.avisoTapados) linhasResumo.push(`Aviso: ${n.avisoTapados}`);
      }
      return [
        ...res.fotos.map((f) => imagem(f.buffer)),
        texto(
          [
            ...linhasResumo,
            ...res.notas,
            res.registoServidor?.length ? "Servidor do projeto:\n" + res.registoServidor.join("\n") : "",
            consola(res.consola),
          ]
            .filter(Boolean)
            .join("\n"),
        ),
      ];
    },
  },
  oficina_ensaios: {
    d: "Gere e corre os ensaios automáticos guardados em ensaios/*.json do projeto (versionados com o projeto, excluídos automaticamente na exportação para o jogador e executáveis num clique no editor). acao: listar, gravar, correr, correr_todos, apagar.",
    p: {
      ...proj,
      acao: { type: "string", enum: ["listar", "gravar", "correr", "correr_todos", "apagar"] },
      ficheiro: { type: "string", description: "Nome ou caminho do ensaio (ex.: ensaios/movimento.json ou 'movimento')" },
      nome: { type: "string", description: "gravar: título legível do ensaio" },
      descricao: { type: "string", description: "gravar: o que este ensaio valida" },
      cena: { type: "string", description: "gravar: cena alvo (vazio = cena principal)" },
      aparelho: { type: "string", enum: ["pc", "telemovel", "telemovel-deitado"] },
      servidor: { type: "boolean" },
      passos: { type: "array", items: { type: "object" }, description: "gravar: passos e asserções do ensaio" },
    },
    r: ["projeto", "acao"],
    f: async (a) => {
      const p = P.achar(a.projeto);
      if (a.acao === "listar") {
        const lista = listarEnsaios(p);
        if (!lista.length) return "Este projeto ainda não tem ensaios em ensaios/*.json.";
        return lista
          .map((e) => {
            const st = e.ultimo
              ? e.ultimo.ok
                ? `PASSOU (${e.ultimo.passou} ok, ${e.ultimo.fps ?? "?"} fps)`
                : `FALHOU (${e.ultimo.falhou} falhas, ${e.ultimo.errosConsola} erros)`
              : "por correr";
            return `- ${e.caminho}: «${e.nome}» (${e.passos} passos) · ${st}${e.descricao ? `\n  ${e.descricao}` : ""}`;
          })
          .join("\n");
      }
      if (a.acao === "gravar") {
        const feito = gravarEnsaio(p, a.ficheiro || a.nome, {
          nome: a.nome || a.ficheiro || "Ensaio",
          descricao: a.descricao || "",
          cena: a.cena || "",
          aparelho: a.aparelho || "pc",
          servidor: !!a.servidor,
          passos: a.passos,
        });
        return `Gravei ${feito.caminho} («${feito.dados.nome}», ${feito.dados.passos.length} passos).`;
      }
      if (a.acao === "apagar") {
        const apagado = apagarEnsaio(p, a.ficheiro || a.nome);
        return `Apaguei ${apagado}.`;
      }
      const s = await nucleo();
      if (a.acao === "correr") {
        const r = await correrEnsaio(s, p, a.ficheiro || a.nome);
        const linhas = [
          `${r.caminho} («${r.dados.nome}»): ${r.ok ? "PASSOU" : "FALHOU"} (${r.passou} certas, ${r.falhou} falhadas, ${r.errosConsola} erros consola, ${r.duracaoMs} ms)`,
          ...r.afirmacoes.map((af) => `  [${af.passou ? "OK" : "FALHOU"}] ${af.nome} (${af.detalhe})`),
          consola(r.consola),
        ];
        return [...r.fotos.map((f) => imagem(f.buffer)), texto(linhas.join("\n"))];
      }
      const todos = await correrTodosEnsaios(s, p);
      if (!todos.total) return "Não há ensaios em ensaios/*.json para correr.";
      return [
        `Ensaios: ${todos.passaram}/${todos.total} passaram (${todos.falharam} falharam).`,
        ...todos.resultados.map(
          (r) =>
            `- [${r.ok ? "PASSOU" : "FALHOU"}] ${r.caminho} («${r.nome ?? r.dados?.nome}»): ${r.passou} ok, ${r.falhou} falhas, ${r.errosConsola} erros (${r.duracaoMs} ms)`,
        ),
      ].join("\n");
    },
  },
  oficina_checkpoint: {
    d: "Cria, lista, compara ou restaura checkpoints leves do projeto (guardados fora da pasta do jogo, para o humano ou a IA poderem voltar atrás sem medo). acao: criar, listar, comparar, restaurar.",
    p: {
      ...proj,
      acao: { type: "string", enum: ["criar", "listar", "comparar", "restaurar"] },
      id: { type: "string", description: "comparar/restaurar: id do checkpoint" },
      titulo: { type: "string", description: "criar: título curto (ex.: 'Antes do boss final')" },
      resumo: { type: "string", description: "criar: resumo do que mudou" },
      autor: { type: "string", enum: ["ia", "humano"] },
    },
    r: ["projeto", "acao"],
    f: (a) => {
      const p = P.achar(a.projeto);
      if (a.acao === "criar") {
        const cp = criarCheckpoint(p, { titulo: a.titulo, autor: a.autor || "ia", resumo: a.resumo });
        return `Checkpoint ${cp.id} criado («${cp.titulo}», ${cp.totalFicheiros} ficheiros guardados).`;
      }
      if (a.acao === "listar") {
        const lista = listarCheckpoints(p);
        if (!lista.length) return "Ainda não há checkpoints para este projeto.";
        return lista
          .map(
            (cp) =>
              `- ${cp.id} [${cp.autor}] «${cp.titulo}» (${cp.quando.slice(0, 19).replace("T", " ")}, ${cp.totalFicheiros} ficheiros)${cp.resumo ? ` — ${cp.resumo}` : ""}`,
          )
          .join("\n");
      }
      if (a.acao === "comparar") {
        const diff = compararCheckpoint(p, a.id);
        return [
          `Checkpoint ${diff.id} («${diff.titulo}»):`,
          `Alterados (${diff.alterados.length}): ${diff.alterados.join(", ") || "nenhum"}`,
          `Novos desde então (${diff.novosAgora.length}): ${diff.novosAgora.join(", ") || "nenhum"}`,
          `Apagados desde então (${diff.apagadosAgora.length}): ${diff.apagadosAgora.join(", ") || "nenhum"}`,
        ].join("\n");
      }
      const res = restaurarCheckpoint(p, a.id);
      return `Restaurado ${res.restaurado} («${res.titulo}»). Repostos: ${res.repostos.length}; removidos: ${res.removidos.length}. Cópia de segurança criada em ${res.seguranca.id}.`;
    },
  },
  oficina_corrigir: {
    d: "Autocorreção segura do projeto: completa «static precarregar» em guiões onde faltam caminhos de recursos/cenas, formata código legível e (com otimizarCenas:true) aplica otimizações seguras (Relva.sombra=false, Ambiente.qualidade='auto'). Cria checkpoint automático antes de gravar.",
    p: {
      ...proj,
      experimentar: { type: "boolean", description: "true: mostra só o que mudaria, sem gravar" },
      precarregar: { type: "boolean", description: "Por omissão true" },
      formatarCodigo: { type: "boolean", description: "Por omissão true" },
      otimizarCenas: { type: "boolean", description: "Por omissão false" },
    },
    r: ["projeto"],
    f: async (a) => {
      const res = await autocorrigirProjeto(P.achar(a.projeto), {
        experimentar: !!a.experimentar,
        precarregar: a.precarregar !== false,
        formatarCodigo: a.formatarCodigo !== false,
        otimizarCenas: !!a.otimizarCenas,
      });
      return [
        res.experimentar ? "Pré-visualização (nada gravado):" : `Autocorreção aplicada${res.checkpoint ? ` (checkpoint ${res.checkpoint.id})` : ""}:`,
        `static precarregar (${res.precarregar.length}): ${res.precarregar.map((x) => `${x.caminho} (+${x.faltam.join(", ")})`).join("; ") || "nada a juntar"}`,
        `Código formatado (${res.codigoArrumado.length}): ${res.codigoArrumado.join(", ") || "nenhum"}`,
        res.codigoFalhou.length ? `Com erro de sintaxe: ${res.codigoFalhou.join("; ")}` : "",
        `Cenas otimizadas (${res.cenasOtimizadas.length}): ${res.cenasOtimizadas.join("; ") || "nenhuma"}`,
      ]
        .filter(Boolean)
        .join("\n");
    },
  },
  oficina_compilar: {
    d: "Compila o projeto (windows, android, linux), neste PC ou no servidor de compilação, conforme o que a Oficina tem. Fica em dist/. Para a Web não se compila: usa oficina_exportar_html. Demora 1 a 3 minutos; se passar de 50 s devolve um id para oficina_trabalho.",
    p: {
      ...proj,
      alvo: { type: "string", enum: ["windows", "android", "linux"] },
      teste: {
        type: "boolean",
        description: "Android: versão de teste, instala-se ao lado da verdadeira",
      },
    },
    r: ["projeto", "alvo"],
    f: async (a) => {
      const s = await nucleo();
      const t = s.compilar(P.achar(a.projeto), a.alvo, a.teste);
      await Promise.race([t.acabou, pausa(50000)]);
      return estado(s, t);
    },
  },
  oficina_testar: {
    d: "Abre a app compilada num ambiente de teste (windows neste PC, android no emulador, linux) e interage com ela. Usa esta em vez do appbuilder_testar: compila pelo caminho da Oficina. Ações: abrir, verificar, ecra, tocar, js, registos, fechar. Se responder «A preparar», chama outra vez com os mesmos argumentos.",
    p: {
      ...proj,
      acao: { type: "string", enum: Object.keys(ACOES) },
      alvo: { type: "string", enum: ["windows", "android", "linux"] },
      compilar: { type: "boolean", description: "abrir: false usa o que já está em dist/" },
      limpar: { type: "boolean", description: "android: apaga antes os dados da app de teste" },
      seletor: { type: "string", description: "tocar: seletor CSS" },
      texto: { type: "string", description: "tocar: texto visível" },
      x: { type: "integer", description: "tocar: píxeis da última imagem" },
      y: { type: "integer" },
      escrever: { type: "string", description: "tocar: texto a escrever" },
      rolar: { type: "string", enum: ["baixo", "cima"] },
      tecla: { type: "string", enum: ["voltar", "inicio"] },
      codigo: { type: "string", description: "js: o que correr na página" },
      espera: { type: "number", description: "verificar: segundos, de 1 a 30" },
      jogo: { type: "boolean", description: "verificar: falha se não houver motor de jogos" },
      fps_minimo: { type: "number" },
      teclas: { type: "array", items: { type: "object" }, description: "verificar: [{ codigo, ms }]" },
      verificacoes: { type: "array", items: { type: "object" }, description: "verificar: [{ nome, js }]" },
    },
    r: ["projeto", "acao"],
    f: async ({ projeto, acao, ...argumentos }) => {
      const s = await nucleo();
      const resposta = await s.ensaios.pedir(P.achar(projeto), acao, argumentos);
      if (resposta.isError) throw new P.Erro(resposta.content[0].text);
      return resposta.content;
    },
  },
  oficina_compilador: {
    d: "Quem compila está pronto? Diz se é este PC ou um servidor, e o que falta instalar.",
    p: {},
    f: () => estadoDoCompilador(),
  },
  oficina_trabalho: {
    d: "O estado de uma compilação.",
    p: { id: { type: "string" } },
    r: ["id"],
    f: async (a) => {
      const s = await nucleo();
      const t = s.trabalhos.get(a.id);
      if (!t) throw new P.Erro("não há esse trabalho");
      await Promise.race([t.acabou, pausa(45000)]);
      return estado(s, t);
    },
  },
  oficina_fisica: {
    d: "Troca o motor de física de um jogo com cenas: jogo (Rapier), real ou preciso (a física da Oficina). O jogo não muda: as funções são as mesmas.",
    p: { ...proj, qual: { type: "string", enum: ["jogo", "real", "preciso"] } },
    r: ["projeto", "qual"],
    f: (a) => P.escolherFisica(P.achar(a.projeto), a.qual),
  },
  oficina_textos: {
    d: "As traduções de um jogo com cenas. Junta tudo o que o jogador lê (cenas e guiões), completa textos/<língua>.json com o que falta (vazio) e devolve os textos por traduzir. Depois preenche os ficheiros com as tuas ferramentas. linguas: a primeira é aquela em que o jogo está escrito.",
    p: {
      ...proj,
      linguas: {
        type: "array",
        items: { type: "string" },
        description: 'Ex.: ["pt", "en"]. Vazio: as que o projeto já tem',
      },
    },
    r: ["projeto"],
    f: async (a) => {
      const e = await completarTextos(P.achar(a.projeto), a.linguas ?? null);
      return e.length
        ? e
            .map(
              (x) =>
                `textos/${x.lingua}.json: ${x.total - x.faltam.length} de ${x.total} traduzidos.${
                  x.faltam.length
                    ? "\nPor traduzir:\n" +
                      x.faltam
                        .slice(0, 200)
                        .map((s) => "- " + JSON.stringify(s))
                        .join("\n")
                    : ""
                }`,
            )
            .join("\n\n")
        : "O projeto só tem a língua em que foi escrito. Diz as outras em «linguas».";
    },
  },
  oficina_motor: {
    d: "O motor de um projeto. Um projeto usa sempre o motor da Oficina, sem o ter lá dentro, e anota no motor.json a versão com que foi visto. Sem mais nada: diz como está. anotar: true, depois de experimentares o jogo com o motor de agora, anota essa versão e tira o aviso. Um projeto antigo pode ainda ter a sua cópia (pasta motor/) e continua a funcionar com ela: anotar: true troca-a pela de agora; passar: \"ver\" compara-a com o motor sem mudar nada; passar: \"sim\" passa o projeto a usar o da Oficina. Recusa se houver ficheiros mudados à mão ou que só existam no projeto. Só usa passar: \"aceitar\" depois de os veres e de o utilizador dizer que sim. A cópia vai para o lixo da Oficina.",
    p: {
      ...proj,
      anotar: { type: "boolean" },
      passar: { type: "string", enum: ["ver", "sim", "aceitar"] },
    },
    r: ["projeto"],
    f: (a) => motorDoProjeto(P.achar(a.projeto), a),
  },
  oficina_exportar: {
    d: "Exporta um projeto completo: uma pasta com o projeto, o motor e o Rust dele, que não precisa da Oficina. Corre com «node correr.mjs» e compila com o appbuilder. O projeto não muda. Para fazer um .exe ou um .apk não é preciso: usa oficina_compilar.",
    p: {
      ...proj,
      destino: {
        type: "string",
        description:
          "Caminho absoluto de uma pasta nova ou vazia. Por omissão, dist/projeto-completo dentro do projeto",
      },
    },
    r: ["projeto"],
    f: async (a) => (await exportarProjeto(P.achar(a.projeto).pasta, a.destino)).texto,
  },
  oficina_exportar_html: {
    d: "Exporta o projeto para a Web: uma pasta com HTML, o motor e a física já compilada, e a mesma pasta num .zip (menos com gerarZip: false). As pastas de «naoExportar», no projeto.json, ficam de fora. Serve em qualquer alojamento de ficheiros, também numa subpasta. O projeto não muda.",
    p: {
      ...proj,
      destino: {
        type: "string",
        description: "Caminho absoluto de uma pasta nova ou vazia. Por omissão, dist/html dentro do projeto",
      },
      gerarZip: {
        type: "boolean",
        description:
          "false: só a pasta, sem o .zip ao lado dela. Usa-o ao exportar para dentro de outro site. Por omissão true",
      },
    },
    r: ["projeto"],
    f: async (a) => {
      const { pasta } = P.achar(a.projeto);
      return (await exportarHtml(pasta, a.destino, undefined, { comZip: a.gerarZip !== false })).texto;
    },
  },
  oficina_procurar: {
    d: "Procura em todo o projeto: nós de todas as cenas (nome, tipo, propriedades, guião, grupos, ligações) e texto dos guiões e dos outros ficheiros. Não procura no motor/ (para isso há motor_pesquisar). Usa-o antes de mudar o nome de um nó, de uma propriedade ou de um ficheiro. Não liga a maiúsculas nem a acentos.",
    p: {
      ...proj,
      texto: { type: "string" },
      igual: { type: "boolean", description: "Só o que está escrito exatamente assim" },
      palavra: { type: "boolean", description: "Só palavras inteiras" },
      limite: { type: "number", description: "Por omissão 100" },
    },
    r: ["projeto", "texto"],
    f: (a) => {
      const r = procurar(P.achar(a.projeto), a.texto, {
        igual: !!a.igual,
        palavra: !!a.palavra,
        limite: a.limite ?? 100,
      });
      if (!r.nos.length && !r.linhas.length)
        return `Nada com «${a.texto}» em ${r.ficheiros} ficheiros.`;
      return [
        r.nos.length && `Nós (${r.nos.length}):`,
        ...r.nos.map(
          (n) =>
            `  ${n.ficheiro}  ${n.caminho} (${n.tipo})${n.onde === "nome" ? "" : `  ${n.onde}: ${n.valor}`}`,
        ),
        r.linhas.length && `Texto (${r.linhas.length}):`,
        ...r.linhas.map((l) => `  ${l.ficheiro}:${l.linha}  ${l.trecho}`),
        r.mais && "Há mais: aumenta «limite» ou procura algo mais certo.",
      ]
        .filter(Boolean)
        .join("\n");
    },
  },
  oficina_substituir: {
    d: 'Substitui um texto em todo o projeto: nomes, propriedades, grupos e ligações das cenas, guiões, traduções e outros ficheiros. Sem gravar: true, só mostra o que mudava: vê isso primeiro. Ou muda tudo ou não muda nada, e recusa se uma cena ou um guião ficasse com um erro. Devolve a cópia do que lá estava; com desfazer: "<cópia>" volta atrás. Não toca no motor/, no backoffice/, no projeto.json nem no app.json, nem num bocado do nome de um ficheiro (para isso há oficina_ficheiro_mudar). Para mudar o nome de um só nó usa oficina_cena_mudar, que acerta os caminhos.',
    p: {
      ...proj,
      texto: { type: "string", description: "O que lá está" },
      por: { type: "string", description: "O que passa a estar. Pode ser vazio" },
      igual: {
        type: "boolean",
        description:
          "Só o que está escrito exatamente assim. Sem isto, não liga a maiúsculas nem a acentos",
      },
      palavra: { type: "boolean", description: "Só palavras inteiras" },
      so: { type: "array", items: { type: "string" }, description: "Só nestes ficheiros" },
      gravar: { type: "boolean", description: "Por omissão false: só mostra" },
      desfazer: {
        type: "string",
        description: "A cópia que uma substituição devolveu: volta a pôr o que lá estava",
      },
    },
    r: ["projeto"],
    f: async (a) => {
      const p = P.achar(a.projeto);
      if (a.desfazer) return `Desfeito em ${reporAntes(p, a.desfazer).repostos.join(", ")}.`;
      const r = await substituir(p, a.texto, a.por, {
        igual: !!a.igual,
        palavra: !!a.palavra,
        so: a.so,
        experimentar: !a.gravar,
      });
      const nomes = r.nomes
        ? `\n${r.nomes} sítios ficaram como estão, por serem nomes de ficheiros.`
        : "";
      if (!r.vezes) return `Nada para substituir com «${a.texto}».${nomes}`;
      const linhas = r.mudados.flatMap((m) => [
        `${m.caminho} (${m.vezes})`,
        ...m.exemplos.map((e) => `  ${e.linha}: ${e.antes}\n   → ${e.depois}`),
      ]);
      return `${r.copia ? "Mudei" : "Mudava"} ${r.vezes} sítios em ${r.mudados.length} ficheiros:\n${linhas.join("\n")}${nomes}\n${r.copia ? `Para desfazer: desfazer: "${r.copia}"` : "Ainda não gravei nada. Para gravar: gravar: true."}`;
    },
  },
  oficina_material: {
    d: 'Faz um ficheiro .material.json a partir de um material de um .glb ou .gltf, com o mesmo aspeto: cor, brilho, opacidade, recorte e as imagens, que saem do modelo para recursos/. Depois muda-se o ficheiro à vontade, sem mexer no modelo. Sem «material», diz os nomes dos materiais e das caras («shape keys») que o modelo tem; as caras usam-se no nó Modelo, com «formas»: {"sorriso": 0.8}, ou num guião com no.forma("sorriso", 0.8). O metal vem (metal e mapaMetal). A luz própria do modelo não vem.',
    p: {
      ...proj,
      modelo: { type: "string", description: "O caminho do modelo, ex.: recursos/robot.glb" },
      material: { type: "string", description: "O nome do material dentro do modelo" },
      ficheiro: {
        type: "string",
        description: "Por omissão, recursos/<material>.material.json. Não escreve por cima",
      },
    },
    r: ["projeto", "modelo"],
    f: ({ projeto, modelo, material, ficheiro }) => {
      const p = P.achar(projeto);
      if (material === undefined) {
        const caminho = P.dentro(p, modelo);
        const listar = (nomes) => nomes.map((nome) => `«${nome}»`).join(", ") || "nenhum";
        const linhas = [`Materiais de ${modelo}: ${listar(materiaisDoGlb(caminho))}.`];
        const formas = formasDoGlb(caminho);
        if (formas.length) linhas.push(`Caras e formas: ${listar(formas)}.`);
        return linhas.join("\n");
      }
      const feito = fazerMaterial(p, modelo, material, { ficheiro });
      const linha = JSON.stringify({ [material]: feito.ficheiro });
      return `Fiz ${feito.ficheiro}: ${JSON.stringify(feito.valores)}\nPara o usar, no nó Modelo: "materiais": ${linha}`;
    },
  },
  oficina_codigo: {
    d: "Diz o que torna o código do projeto difícil de ler (várias instruções por linha, linhas compridas, falta de tipos, nomes de uma letra, funções enormes, funções sem o bloco /** */ por cima, comentários dentro de funções), os piores ficheiros primeiro. Corre-o sempre no fim de escrever código. Com arrumar: true, indenta e põe uma instrução por linha, sem mudar o que o código faz; os nomes, os tipos e a divisão em funções são contigo. Num projeto onde outra pessoa está a trabalhar, arruma só os teus ficheiros.",
    p: {
      ...proj,
      ficheiro: { type: "string", description: "ex.: guioes/porta.js. Vazio: todos os do projeto" },
      arrumar: { type: "boolean", description: "Grava os ficheiros já indentados" },
    },
    r: ["projeto"],
    f: async (a) => {
      const p = P.achar(a.projeto);
      const feito = a.arrumar ? await arrumarProjeto(p, a.ficheiro || null) : null;
      const lista = relatorio(p, a.ficheiro || null);
      return [
        feito && `Arrumados: ${feito.mudaram.join(", ") || "nenhum, já estavam"}.`,
        feito?.falharam.length &&
          `Com erros de sintaxe, ficaram como estavam:\n  ${feito.falharam.join("\n  ")}`,
        lista.length
          ? `Difíceis de ler (${lista.length}):\n` +
            lista
              .slice(0, 40)
              .map((r) => "- " + emTexto(r))
              .join("\n")
          : "Nada a dizer: o código lê-se bem.",
        lista.length > 40 && `E mais ${lista.length - 40}.`,
      ]
        .filter(Boolean)
        .join("\n");
    },
  },
  oficina_verificar: {
    d: "Verifica todas as cenas de um projeto (tipos, propriedades, limites, nomes repetidos, propriedades dos guiões, sinais e métodos das ligações, e ficheiros em falta). Com medir: true corre o jogo sem janela, com guiões, e devolve CPU, GPU, memória, orçamento e o gasto dos nós mais pesados. Com fugas: N entra e sai da cena N vezes e diz o que sobe: placa gráfica, nós, física, elementos da página, ouvintes e memória do JavaScript.",
    p: {
      ...proj,
      ...cenaP,
      medir: {
        type: "boolean",
        description:
          "Corre o jogo nesta cena e mede CPU, GPU, memória, orçamento e os nós mais pesados",
      },
      fugas: {
        type: "number",
        description: "Número de trocas de cena para testar fugas, de 3 a 30 (ex.: 5)",
      },
    },
    r: ["projeto"],
    f: async (a) => {
      const p = P.achar(a.projeto);
      const r = await verificarProjeto(p);
      const linhas = [`${r.projeto}: ${r.resumo}`];
      for (const c of r.cenas)
        linhas.push(
          `- ${c.ficheiro}: ${c.nos} nós${c.erros ? `, ${c.erros} erros` : ""}${c.avisos ? `, ${c.avisos} avisos` : ""}`,
        );
      for (const e of r.erros.slice(0, 40)) {
        const dica = dicaDeCorrecao(e);
        linhas.push(`[ERRO] ${e.cena}${e.no ? " · " + e.no : ""}: ${e.mensagem}${dica ? `\n  → Dica: ${dica}` : ""}`);
      }
      for (const av of r.avisos.slice(0, 30)) {
        const dica = dicaDeCorrecao(av);
        linhas.push(`[AVISO] ${av.cena}${av.no ? " · " + av.no : ""}: ${av.mensagem}${dica ? `\n  → Dica: ${dica}` : ""}`);
      }
      for (const ot of (r.otimizacao ?? []).slice(0, 20)) {
        const dica = dicaDeCorrecao(ot);
        linhas.push(`[OTIMIZAR] ${ot.cena}${ot.no ? " · " + ot.no : ""}: ${ot.mensagem}${dica ? `\n  → Dica: ${dica}` : ""}`);
      }
      const aviso = P.avisoDoMotor(p);
      if (aviso)
        linhas.push(`[MOTOR] ${aviso} Joga-o, e depois usa oficina_motor com anotar: true.`);
      if (r.codigo.length)
        linhas.push(
          `Código difícil de ler em ${r.codigo.length} ${r.codigo.length === 1 ? "ficheiro" : "ficheiros"} (${r.codigo
            .slice(0, 5)
            .map((c) => c.ficheiro)
            .join(", ")}${r.codigo.length > 5 ? "…" : ""}): vê oficina_codigo.`,
        );
      if (a.medir || (a.fugas && a.fugas > 0)) {
        const s = await nucleo();
        const f = a.cena || principal(p);
        const MB = 1048576;
        if (a.medir) {
          const d = await medirJogo(s, p, { cena: f });
          let orc = { triangulos: 300000, chamadas: 150, memoriaMb: 256, msCpu: 16.6 };
          try {
            orc = { ...orc, ...(JSON.parse(P.ler(p, "projeto.json").texto).orcamento ?? {}) };
          } catch {
            /* omissão */
          }
          const acima = [
            [d.triangulos, orc.triangulos, "triângulos", ""],
            [d.chamadas, orc.chamadas, "chamadas", ""],
            [+(d.memoriaGpu / MB).toFixed(1), orc.memoriaMb, "memória na placa", " MB"],
            [+d.msCpu.toFixed(2), orc.msCpu, "CPU", " ms"],
          ]
            .filter(([v, max]) => v > max)
            .map(([v, max, n, u]) => `${n} (${v} > ${max}${u})`);
          const eh2d = d.triangulos === undefined && d.sprites !== undefined;
          const detalheGpu = eh2d
            ? `${d.sprites} sprites, ${d.chamadas} chamadas, ${d.luzes ?? 0} luzes`
            : `${d.triangulos} triângulos, ${d.chamadas} chamadas, ${(d.memoriaGpu / MB).toFixed(1)} MB na placa (${d.texturas} texturas, ${d.malhas} malhas, ${d.buffers} buffers, ${d.programas} shaders)`;
          linhas.push(
            `\nMedição do jogo em ${f} (1280 × 720, neste PC): ${Math.round(d.fps)} fps, CPU ${d.msCpu.toFixed(2)} ms por fotograma a 60 por segundo (física ${d.msFisica.toFixed(2)}), GPU ${Number.isFinite(d.msGpu) ? d.msGpu.toFixed(2) + " ms" : "n/d"}, ${detalheGpu}, ${d.nos} nós.`,
          );
          linhas.push(
            acima.length
              ? `ORÇAMENTO ULTRAPASSADO: ${acima.join(", ")}.`
              : `Dentro do orçamento (${orc.triangulos} triângulos, ${orc.chamadas} chamadas, ${orc.memoriaMb} MB, ${orc.msCpu} ms de CPU).`,
          );
          const um = (x) =>
            `  ${x.caminho ?? x.nome} [${x.tipo}]: ${x.ms.toFixed(3)} ms (só dele ${x.msProprio.toFixed(3)}), ${x.triangulos} triângulos, ${x.objetos} objetos, ${x.chamadas} chamadas`;
          if (d.porNo.length)
            linhas.push(
              "Nós que mais desenham (com os filhos, sem sombras):",
              ...d.porNo.slice(0, 8).map(um),
              "Nós que mais tempo de CPU gastam, só eles:",
              ...[...d.porNo]
                .sort((x, y) => y.msProprio - x.msProprio)
                .slice(0, 8)
                .map(um),
            );
          if (d.dicas?.length) {
            linhas.push("Sugestões de otimização medidas:", ...d.dicas.map((t) => `  [OTIMIZAR] ${t}`));
          }
          linhas.push(consola(d.consola));
        }
        if (a.fugas > 0) {
          const g = await fugasDoJogo(s, p, { cena: f, vezes: a.fugas });
          const v = (c, x) => (c.bytes ? (x / MB).toFixed(2) + " MB" : x);
          linhas.push(
            `\nTeste de fugas (${g.vezes} trocas em ${f}, com guiões): ${
              g.ok
                ? "SEM FUGAS"
                : "FUGA DETETADA em " +
                  g.contas
                    .filter((c) => c.fuga)
                    .map((c) => c.nome)
                    .join(", ")
            }.`,
            ...g.contas.map(
              (c) =>
                `  ${c.fuga ? "FUGA " : "certo"} ${c.nome}: ${v(c, c.antes)} → ${v(c, c.depois)}${c.fuga ? ` (${c.voltas.map((x) => v(c, x)).join(", ")})` : ""}`,
            ),
          );
          if (g.erros.length)
            linhas.push("Erros na consola durante o teste: " + g.erros.join(" | "));
        }
      }
      return linhas.join("\n");
    },
  },
  oficina_abrir: {
    d: "Abre o editor da Oficina no ecrã do utilizador.",
    p: {},
    f: () => {
      spawn(process.execPath, [join(NUCLEO, "nucleo.mjs")], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      }).unref();
      return "A abrir a Oficina no browser.";
    },
  },
};
/**
 * O que oficina_motor faz: diz como está o motor de um projeto, anota a versão ou tira a cópia.
 * @param {{ pasta: string }} p
 * @param {{ anotar?: boolean, passar?: "ver" | "sim" | "aceitar" }} pedido
 * @returns {string}
 */
function motorDoProjeto(p, { anotar, passar }) {
  if (passar)
    return P.usarMotorDaOficina(p, {
      experimentar: passar === "ver",
      aceitar: passar === "aceitar",
    }).texto;
  if (anotar) return P.atualizarMotor(p);
  const motor = P.estadoDoMotor(p);
  if (!motor) return "Este projeto não usa o motor de jogos.";
  if (motor.proprio) {
    const diferentes = P.motorVelho(p);
    return `Este projeto tem a sua própria cópia do motor, e usa-a (${diferentes} ficheiros diferentes do motor de agora). Para usar o da Oficina: passar: "ver", e depois passar: "sim".`;
  }
  return P.avisoDoMotor(p) || `Usa o motor da Oficina, versão ${motor.agora}, e já foi visto com ela.`;
}
function estado(s, t) {
  const r = s.resumo(t);
  return `${r.nome}: ${r.estado} (${r.segundos} s, id ${r.id})\n${r.ficheiros.map((f) => `${f.caminho} (${(f.tamanho / 1048576).toFixed(1)} MB)`).join("\n")}${r.estado === "pronto" ? "" : "\n" + r.registo.slice(-25).join("\n")}`;
}

let deOutros = null;
async function outros() {
  if (deOutros) return deOutros;
  const m = new Map();
  await Promise.all(
    FILHOS.map(async (f) => {
      try {
        for (const t of await f.ferramentas()) m.set(t.name, { f, t });
      } catch (e) {
        console.error(`${f.nome}: ${e.message}`);
      }
    }),
  );
  return (deOutros = m);
}
async function tratar(m) {
  if (m.method === "initialize")
    return {
      protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "oficina", version: "1.0.0" },
      instructions: INSTRUCOES,
    };
  if (m.method === "ping") return {};
  if (m.method === "tools/list")
    return {
      tools: [
        ...Object.entries(F).map(([name, t]) => ({
          name,
          description: t.d,
          inputSchema: { type: "object", properties: t.p, ...(t.r ? { required: t.r } : {}) },
        })),
        ...[...(await outros()).values()].map((o) => o.t),
      ],
    };
  if (m.method === "tools/call") {
    const { name, arguments: a = {} } = m.params;
    try {
      if (!Object.hasOwn(F, name)) {
        const o = (await outros()).get(name);
        if (!o) throw new P.Erro("não há a ferramenta " + name);
        return await o.f.chamar(name, a);
      }
      for (const k of F[name].r ?? [])
        if (a[k] === undefined || a[k] === "") throw new P.Erro("falta «" + k + "»");
      const r = await F[name].f(a);
      return { content: Array.isArray(r) ? r : [texto(r)] };
    } catch (e) {
      return { content: [texto(e.message)], isError: true };
    }
  }
  throw Object.assign(new Error("método desconhecido: " + m.method), { code: -32601 });
}
const sair = () => {
  for (const f of FILHOS) f.fechar();
  fechar();
  servidor?.parar();
  setTimeout(() => process.exit(0), 300);
};
createInterface({ input: process.stdin })
  .on("line", async (l) => {
    let m;
    try {
      m = JSON.parse(l);
    } catch {
      return;
    }
    if (m.id === undefined) return;
    let r;
    try {
      r = { result: await tratar(m) };
    } catch (e) {
      r = { error: { code: e.code ?? -32603, message: e.message } };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...r }) + "\n");
  })
  .on("close", sair);
process.on("SIGTERM", sair);
