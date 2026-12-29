// Lista de comandos: [[["Espaço"], "saltar"], ...]
export function ajuda(ui, lista, { titulo = "Comandos" } = {}) {
  return ui.abrir({
    nome: "ajuda",
    titulo,
    conteudo: [ui.comandos(lista)],
    botoes: [{ texto: "Voltar", icone: "voltar", principal: true, ao: () => ui.voltar() }],
  });
}
