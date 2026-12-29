# Especificação da v1: motor de física em Rust

Decisão do validador, 24/12/2026. As provas estão em `pesquisa/C-validacao.md`. Os algoritmos têm protótipo em `pesquisa/proto/validador/`.

## 1. Promessa

«Simula mecânica clássica à escala humana, em 2D e 3D, com erro medido.» Um mundo, dois modos:

| | JOGO | PRECISO |
|---|---|---|
| Passo | 1/60 s com 4 subpassos | pedido pelo utilizador; subpassos automáticos |
| Contacto | suave, 4 iterações com *warm start* | duro, até ao resíduo |
| Impactos | no fim do subpasso | localizados no tempo |
| Dormir, limite de velocidade | sim | não |
| Juntas, rotação, gás | **iguais** | **iguais** |
| Se não convergir | regista e continua | divide o passo; depois devolve erro |

## 2. Módulos

Um *workspace* Cargo:

```
nucleo/     Real=f64, vetores, quaterniões, LDLᵀ, ilhas, passo, livro de contas, gravar/repor
geo2/ geo3/ formas, árvore AABB, SAT/GJK, manifolds, raios
dominios/   gravidade N-corpos, veios e engrenagens, pneu, motor de combustão
wasm/       fachada fina com wasm-bindgen; saída em f32
testes/     casos obrigatórios e referências (1 GDL, DOP853 em ficheiro)
```

Regras: sem bibliotecas de física. `sin`, `cos`, `ln`, `exp`, `pow` de uma só implementação em Rust puro, com versão fixa. Sem `mul_add`, sem `HashMap` no passo, sem *threads*.

## 3. Algoritmos

### 3.1 Passo único (duas fases)

```
fase 1   u½ = u0 + ½h·M⁻¹f(q0) + M⁻¹J0ᵀλ1 + M⁻¹Jc0ᵀd1
         q1 = q0 ⊕ h·u½
         Newton: C(q1)=0                          tolerância 1e-12 m, máx. 20
         contacto suave (JOGO) ou 0 ≤ d1 ⟂ g(q1) ≥ 0 (PRECISO)
domínios avançam UMA vez, de q0 para q1 (gás, pneu, veios)
fase 2   u1 = u½ + ½h·M⁻¹f(q1) + M⁻¹J1ᵀλ2 + M⁻¹Jc1ᵀd2
         J1·u1 = 0 ;  0 ≤ d1+d2 ⟂ vn(u1) + e·vn(u0) ≥ 0 ;  atrito limitado por μ·(d1+d2)
```

Velocidade da junta em Newton: `[h·J1·M⁻¹·J0ᵀ]·δ = −C`. Em 3D usa a derivada exata da rotação (`A` em `v4_rattle3d.py`).

**Nunca** projetar a velocidade no plano tangente novo sem a fase 1. É a causa da perda de energia: `P = (h/2)·‖a_c‖²_M`.

### 3.2 Rotação 3D: Moser-Veselov

Estado: quaternião `q` e momento angular `Π` no corpo.

```
resolver f (Newton 3×3):  h·Π½ = 2f₀·I·f + 2f×(I·f),   f₀ = √(1−|f|²)
q1 = q0·(f₀, f);   Π* = R(f)ᵀ·Π½
```

Em 2D basta `θ1 = θ0 + h·ω½`.

### 3.3 Juntas

- Linhas elementares: ponto (3), direção do ponto (1 ou 2), eixos perpendiculares (1), ângulo acumulado (1). Com elas: esférica, revoluta, prismática, cilíndrica, cardan, soldada.
- Motores e limites: linhas unilaterais ou limitadas. Entram no solver de contacto, não no direto.
- Solver direto: LDLᵀ denso por componente ligada, com regularização `1e-11 × traço médio`. Avisar quando há redundância: as reações não são únicas.
- Acima de 60 linhas: eliminar primeiro as cadeias que só tocam um corpo (cada cilindro).
- O contacto usa `W = M⁻¹ − M⁻¹Jᵀ S⁻¹ J M⁻¹`.
- Antes do primeiro passo: montar posições sem criar velocidade; projetar a velocidade; informar as duas correções.

### 3.4 Contacto

- Deteção uma vez por passo no JOGO, em cada subpasso no PRECISO.
- 2D: círculo, cápsula, polígono (SAT). 3D: esfera, cápsula, caixa, casco convexo, malha fixa. GJK para distância.
- Manifold: 2 pontos em 2D, 4 em 3D, com identificador de característica.
- **JOGO:** linha suave do Soft Step. Mais correção especulativa `s/h`.
- **PRECISO:** Newton semissuave no mapa natural. Recurso: 50 varrimentos de PGS e repetir. Resíduo **escalado pela massa efetiva**.
- Atrito: cone. Combinar `μ=√(μ₁μ₂)` e `e=max(e₁,e₂)`, com tabela por par.
- Impacto no PRECISO: dividir o passo até ~1e-10 m **antes** do contacto, depois impacto de duração nula. Máximo 8 divisões; a seguir, tratar como contacto permanente.

### 3.5 Forças

- Gravidade uniforme e N-corpos por soma direta, pares `i<j`, ε opcional.
- Molas e amortecedores como força quando `h·ω ≤ 0,5`. Acima disso, linha suave implícita e aviso: há amortecimento numérico.
- Sistemas sem juntas nem contacto: Yoshida 4 (passo fixo) ou Dormand-Prince 5(4) (passo adaptativo).

### 3.6 Engrenagens

Ângulos relativos ao suporte, guardados como voltas inteiras + fração.

```
C = r₁·θ₁ ± r₂·θ₂ − C₀          (+ externa, − interna)
J = ( r₁·a₁ , ±r₂·a₂ , −(r₁·a₁ ± r₂·a₂) )     a = eixo no mundo; 3.ª coluna = suporte, obrigatória
```

Inclui cremalheira (com ponto de contacto), diferencial `(1, −½, −½)`, planetária como duas engrenagens e embraiagem como linha limitada. Folga: `|C| ≤ j/2`.

### 3.7 Pneu

Roda = corpo com rotação própria. Raio para o solo, mola e amortecedor de suspensão, `F_z ≥ 0`.

```
u̇ = (ωR−v_x, −v_y) − (|v_x|/σ)·u      implícito em u ;  σ = 0,3 m
s = |u|/σ ;  F = F_z·D·sin(C·atan(B·s − E·(B·s − atan(B·s)))) na direção de u
```

Limitar `s ≤ 3`. Abaixo de 1 m/s somar amortecimento. `|F| ≤ D·F_z`. A rotação da roda resolve-se com inércia efetiva `I + h·R²·∂F/∂v_s`. O binário da transmissão tem reação no chassis.

### 3.8 Motor de combustão (4 em linha)

- 9 corpos rígidos. Ordem 1-3-4-2, moentes 0-180-180-0. Volume pela posição real do pistão.
- Gás por cilindro: estado (m, T). Subpasso ≤ 0,5° de cambota, ponto médio.

```
m·c_v·Ṫ = Q̇_comb − Q̇_par − p·V̇ + Σṁ·h_montante − u(T)·ṁ
γ = 1,375 − 6,99e-5·T ;  c_v = R/(γ−1) ;  u = ∫c_v dT = −(R/b)·ln[(a−1−bT)/(a−1)] ;  h = u + R·T
```

- Wiebe a=5, n=3, Δθ=55°, normalizada e cortada em y=1. PCI 44 MJ/kg, AFR 14,7, η_c 0,95.
- Woschni 3,26 com **p em kPa** e `V_d` de um cilindro. Orifício compressível nas válvulas e na borboleta.
- Chen-Flynn: 0,3 bar; 0,006; 0,05; 8,5e-4; `S_f = ω·S/2`. Converter bar para Pa. Aplicar como atrito limitado.
- Força do gás no pistão e a oposta no bloco. Binário e rpm **saem** da simulação.

### 3.9 Domínios futuros

```rust
trait Dominio {
    fn forcas(&self, m: &Mundo, t: Real, f: &mut Forcas);   // chamado em q0 e em q1
    fn avancar(&mut self, antes: &Estado, depois: &Estado, h: Real); // UMA vez por passo
    fn energia(&self) -> Contas;                            // armazenada, dissipada, trocada
    fn passo_maximo(&self) -> Real;
    fn gravar(&self) -> Vec<u8>;
    fn repor(&mut self, b: &[u8]);
}
```

N-corpos, pneu e motor usam este contrato na v1, sem exceções. É a prova de que serve para campos, calor e fluidos.

### 3.10 Livro de contas

Em cada passo: energia por tipo, trabalho externo, dissipado (atrito, impacto, amortecimento), **resíduo numérico**, P, L, max|C|, iterações e falhas. No PRECISO, repetir com h/2 dá o erro estimado e a ordem observada. Se a ordem sair de 2,0 ± 0,2, dizer «não convergido».

## 4. Constantes

| Constante | Valor |
|---|---|
| Subpassos JOGO | 4 a 60 Hz |
| Contacto suave | 30 Hz, no máximo 0,125/h; ζ=10 |
| Velocidade máxima de saída | 3 m/s |
| Margem especulativa | 20 mm; menor em peças pequenas |
| Limiar de ressalto | JOGO 1 m/s; PRECISO `2·g·h` |
| Dormir | 0,05 m/s durante 0,5 s |
| Rotação por subpasso | JOGO ≤ 0,65 rad; PRECISO ≤ 0,08 rad |
| Regularização | 1e-11 |
| G | 6,6743e-11 |

A regra da rotação aumenta sozinha os subpassos do mundo: 6000 rpm pedem ~960 Hz no JOGO e ~8 kHz no PRECISO.

## 5. Ordem de construção e aceitação

Cada etapa só fecha com os testes verdes. «Ordem» = declive ao dividir h por 2.

| # | Etapa | Aceitação |
|---|---|---|
| 1 | Matemática, corpos 2D/3D, Moser-Veselov, Verlet, Yoshida, DP5, contas, gravar/repor | Queda livre 1e-12. Pêndulo 90°: 1,180340599. Kepler ordem 2 e 4. Dzhanibekov: E e L 1e-12, ordem 2,0 ± 0,1, meio período 2,753084 s. Figura em 8: retorno 1e-6. Repor e repetir dá bits iguais. |
| 2 | Juntas 2D e 3D, solver direto, RATTLE | Biela 2D a 6000 rpm: ΔE < 5e-4 a 4 kHz, < 1 % a 960 Hz, **fase < 10° em 100 voltas a 4 kHz**. Pião de Brüls: ordem 2,0 ± 0,1. Biela espacial: ordem 2. Duplo quadrilátero: repetir a tabela do Exudyn até fator 3. |
| 3 | Domínio, engrenagens, veios, embraiagem | Willis 1e-10. Chassis livre com motor interno: L total 1e-12. Potência 1e-10. |
| 4 | Gás e motor de 4 cilindros **em 2D** | pV^γ 1e-6. Otto 0,6096. **Saldo do ciclo com válvulas < 0,1 %.** Gás contra pistão < 0,1 % a 4 kHz. Corpos contra 1 GDL: ordem 2, < 0,5° em 0,12 s a 4 kHz. Bloco livre: L 1e-10. Binário 120 a 210 N·m, p_max 45 a 90 bar. |
| 5 | **Demonstração visual do motor** no browser (primeira entrega ao utilizador) | 60 fps com o motor a 3000 rpm. Mostra rpm, binário e resíduo. |
| 6 | Colisão e contacto 2D, dois modos | Plano 1e-9 (P), 1 mm em 10 s (J). Rolar 5/7, 2/3 e 1/2. Bola e=1: 1e-6 em 10 s (P). Pilha de 10 estável 10 s. Folga do pistão: atrito converge. Nunca ganhar energia > 0,01 %. |
| 7 | Colisão e contacto 3D, malhas | Os mesmos em 3D, e cone sem direção preferida. Arestas internas não prendem. **Começar por um protótipo do Newton 3D com 4 pontos.** |
| 8 | Roda e veículo | Travagem bloqueada: distância a 3 % da calculada. Parado em rampa 0,2 rad: < 5 mm e depois v=0. Transferência `(h/L)·M·a` a 2 %. O motor da etapa 4 move o carro. |
| 9 | Motor de 4 cilindros em 3D | Redundâncias resolvidas; igual ao 2D a 0,5°. |
| 10 | Fachada WASM e medições | Mesmo *hash* em nativo e WASM. Comparar com o Rapier na cena de `medidas/fisica3d`. Meta: até 2× o tempo do Rapier. |

**Ponto de decisão na etapa 7:** se o Newton 3D não for robusto, o PRECISO usa PGS com muitos subpassos e mostra o resíduo. O resto não muda.

## 6. Fora da v1

- Eletromagnetismo, aerodinâmica, calor, deformáveis, fluidos.
- Radau, BDF, generalized-α, Barnes-Hut.
- Dentes de engrenagem em contacto (só restrição de razão).
- Detonação, ondas nos coletores, química.
- *Threads*, SIMD manual, f32 interno, passos diferentes por ilha.
- Trocar o Rapier na GameEngine. A v1 só prova o contrato; a troca é outra fase e precisa de autorização.

## 7. Limites a dizer ao utilizador

- «Realista» quer dizer erro medido. Atrito, pneu e combustão são modelos calibrados.
- No JOGO, manter massas em contacto até 10:1. Com 1000:1 o corpo leve é esmagado.
- Ângulos após muitas voltas perdem fase, mesmo com energia certa.
- Molas muito rígidas pedem passo pequeno ou aceitam amortecimento.
