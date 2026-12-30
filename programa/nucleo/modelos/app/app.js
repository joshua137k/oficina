// NOME_DA_APP. O AppBridge (guardar ficheiros, notificações, módulos nativos...) já existe quando a app corre.
const lista = document.querySelector("#lista");
const vazio = document.querySelector("#vazio");
const form = document.querySelector("#novo");
let notas = JSON.parse(localStorage.getItem("notas") ?? "[]");

/** Grava as notas e desenha a lista outra vez, com um botão para tirar cada uma. */
function mostrar() {
  localStorage.setItem("notas", JSON.stringify(notas));
  vazio.hidden = notas.length > 0;
  lista.replaceChildren(
    ...notas.map((texto, i) => {
      const li = document.createElement("li");
      const tirar = document.createElement("button");
      li.append(texto);
      tirar.textContent = "Tirar";
      tirar.addEventListener("click", () => {
        notas.splice(i, 1);
        mostrar();
      });
      li.append(tirar);
      return li;
    }),
  );
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  notas.unshift(form.texto.value.trim());
  form.reset();
  mostrar();
});
mostrar();
