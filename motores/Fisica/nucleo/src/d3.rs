//! Mundo 3D. O mesmo passo de duas fases do 2D, com a rotação integrada por Moser-Veselov discreto:
//! conserva energia e momento angular de um corpo livre à precisão da máquina.
//! Estado: q = [x, quaternião] por corpo, v no mundo, Π = I·ω no referencial do corpo.
use crate::colisao3::*;
use crate::dominio::*;
pub use crate::juntas3::*;
use crate::linear::Lu;
pub use crate::malha3::Malha3;
use crate::mat::*;
use crate::{Modo, Real, FIXO};
use std::collections::BTreeMap;

const REG: Real = 1e-11;
const TOL: Real = 1e-12;
type U = Vec<(V3, V3)>;

#[derive(Clone, Default)]
struct Mecanismo {
    juntas: Vec<usize>,
    linhas: Vec<Linha3>,
    s: Lu,
}

struct Desigual {
    l: Linha3,
    /// Resposta (Δv, Δω no corpo) a um impulso unitário, com a reação das juntas.
    p: Resposta,
    lo: Real,
    hi: Real,
    vies: Real,
    ms: Real,
    is: Real,
    d: Real,
    imp: Real,
    base: Real,
}
/// Quase sempre são só os dois corpos do contacto: esses cabem aqui sem pedir memória. O resto do mecanismo vai para `mais`.
#[derive(Default)]
struct Resposta {
    n: usize,
    a: [(usize, V3, V3); 2],
    mais: Vec<(usize, V3, V3)>,
}
impl Resposta {
    fn push(&mut self, e: (usize, V3, V3)) {
        if self.n < 2 {
            self.a[self.n] = e;
            self.n += 1;
        } else {
            self.mais.push(e);
        }
    }
    fn iter(&self) -> impl Iterator<Item = &(usize, V3, V3)> { self.a[..self.n].iter().chain(&self.mais) }
    fn iter_mut(&mut self) -> impl Iterator<Item = &mut (usize, V3, V3)> { self.a[..self.n].iter_mut().chain(&mut self.mais) }
}
type Coluna = (usize, [V3; 6], [V3; 6]);
/// Linhas cujo impulso conjunto nunca passa de `lim` × impulso normal.
struct Atrito {
    l: Vec<Desigual>,
    lim: Real,
    /// 1 / maior valor próprio (ou um majorante dele).
    inv: Real,
}
/// Contacto: normal e duas tangentes; atuador: só a primeira linha.
struct Bloco {
    n: Desigual,
    /// Atrito no ponto (μ) e resistência a rolar e a rodar sobre o ponto (braço em metros).
    atrito: [Option<Atrito>; 2],
    dono: usize,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Estatisticas3 {
    pub passos: usize,
    pub newton: usize,
    pub varrimentos: usize,
    pub falhas: usize,
    pub penetracao_max: Real,
}

#[derive(Clone)]
pub struct Estado3 {
    pub q: Vec<Real>,
    pub v: Vec<V3>,
    pub pi: Vec<V3>,
    pub t: Real,
    contactos: Vec<Contacto3>,
    atuadores: Vec<[Real; 2]>,
    ang_j: Vec<[Real; 2]>,
    ang_a: Vec<Real>,
    f: Vec<V3>,
    contas: Contas,
    e0: Real,
    dominios: Vec<Vec<Real>>,
    reac: (Vec<[V3; 2]>, Vec<Real>, Real),
    vibra: Real,
}

pub struct Mundo3 {
    pub q: Vec<Real>,
    pub v: Vec<V3>,
    /// Momento angular no referencial do corpo.
    pub pi: Vec<V3>,
    pub massa: Vec<Real>,
    pub inercia: Vec<M3>,
    im: Vec<Real>,
    ii: Vec<M3>,
    pub gravidade: V3,
    /// Por corpo: força no centro de massa e binário, no mundo. Ficam constantes até quem as pôs as mudar.
    pub aplicadas: Vec<(V3, V3)>,
    pub formas: Vec<Forma3>,
    /// Cenários fixos feitos de triângulos.
    pub malhas: Vec<Malha3>,
    pub juntas: Vec<Junta3>,
    ang_j: Vec<[Real; 2]>,
    pub atuadores: Vec<Atuador3>,
    pub ang_a: Vec<Real>,
    pub impulso_atuadores: Vec<[Real; 2]>,
    pub dominios: Vec<Box<dyn Dominio>>,
    pub modo: Modo,
    pub iteracoes: usize,
    pub t: Real,
    pub contactos: Vec<Contacto3>,
    pub contas: Contas,
    pub est: Estatisticas3,
    e0: Real,
    /// Palpite da rotação do passo (parte vetorial do quaternião).
    f: Vec<V3>,
    mec: Vec<Mecanismo>,
    mec_de: Vec<usize>,
    /// Por corpo de um mecanismo: como o mecanismo todo responde a um empurrão nele (3 lineares, 3 angulares).
    /// Calcula-se uma vez por fase e serve todos os contactos desse corpo.
    resp: Vec<std::cell::OnceCell<Vec<Coluna>>>,
    preparado: bool,
    sem_abertos: bool,
    /// Ilha a que pertence cada corpo adormecido (usize::MAX: acordado).
    ilha: Vec<usize>,
    ilhas: Vec<Ilha>,
    /// Há quanto tempo cada corpo está quase parado.
    calmo: Vec<Real>,
    /// Corpos adormecidos tocados por algo que se mexe.
    tocados: Vec<usize>,
    /// Pares de corpos (menor, maior) que não chocam entre si, por ordem: peças ligadas por uma junta.
    pub sem_choque: Vec<(usize, usize)>,
    /// Mede as reações das juntas (custa um pouco).
    pub medir: bool,
    /// Por junta: impulso no corpo A desde `zerar_reacoes`, linear e angular (em torno do centro de A), no mundo.
    pub reacoes: Vec<[V3; 2]>,
    /// Por atuador: impulso desde `zerar_reacoes`.
    pub reac_atuadores: Vec<Real>,
    pub reac_tempo: Real,
    /// Por junta: impulso no corpo A durante este passo, no mundo.
    imp_j: Vec<V3>,
    /// A vibração mais rápida (rad/s) que a força das juntas dá a um corpo leve. O passo tem de a acompanhar.
    vibra: Real,
}

/// Corpos parados que se tocam entre si. Enquanto dormem não custam contas.
#[derive(Clone, Default)]
struct Ilha {
    corpos: Vec<usize>,
    contactos: Vec<Contacto3>,
}
/// Um corpo adormece ao fim de `SONO` segundos abaixo destas velocidades (m/s e rad/s).
const SONO: Real = 0.6;
const PARADO: (Real, Real) = (0.06, 0.12);

/// Quanto o passo pode avançar na vibração mais rápida das juntas, em radianos (jogo, preciso).
const VIBRA: (Real, Real) = (0.7, 0.35);
fn raiz(p: &mut [usize], mut i: usize) -> usize {
    while p[i] != i {
        p[i] = p[p[i]];
        i = p[i];
    }
    i
}
fn maior(v: impl Iterator<Item = Real>) -> Real { v.fold(0., |a, x| a.max(x.abs())) }

/// Rotação discreta: resolve h·Π = 2f₀·I·f + 2f×(I·f). Devolve f e a derivada da rotação em relação a Π.
fn moser_veselov(i: &M3, a: V3, mut f: V3) -> Option<(V3, M3)> {
    for _ in 0..30 {
        let c2 = 1. - f.n2();
        if !(c2 > 0.01) {
            return None;
        }
        let c = c2.sqrt();
        let jf = i.v(f);
        let g = jf * (2. * c) + f.cruz(jf) * 2. - a;
        let d = (*i * (2. * c) - M3::externo(jf, f) * (2. / c) + (M3::anti(f) * *i - M3::anti(jf)) * 2.).inv();
        let df = d.v(g);
        f -= df;
        if maior(df.0.into_iter()) < 1e-15 {
            return Some((f, (M3::ID * c + M3::externo(f, f) * (1. / c) - M3::anti(f)) * d * 2.));
        }
    }
    None
}

impl Mundo3 {
    pub fn novo(modo: Modo) -> Mundo3 {
        Mundo3 {
            q: vec![], v: vec![], pi: vec![], massa: vec![], inercia: vec![], im: vec![], ii: vec![], gravidade: v3(0., -9.81, 0.), aplicadas: vec![], formas: vec![], malhas: vec![],
            juntas: vec![], ang_j: vec![], atuadores: vec![], ang_a: vec![], impulso_atuadores: vec![], dominios: vec![], modo, iteracoes: 4, t: 0.,
            contactos: vec![], contas: Contas::default(), est: Estatisticas3::default(), e0: 0., f: vec![], mec: vec![], mec_de: vec![], resp: vec![],
            preparado: false, sem_abertos: false, ilha: vec![], ilhas: vec![], calmo: vec![], tocados: vec![],
            sem_choque: vec![], medir: false, reacoes: vec![], reac_atuadores: vec![], reac_tempo: 0., imp_j: vec![], vibra: 0.,
        }
    }
    pub fn n(&self) -> usize { self.massa.len() }
    pub fn pos(&self, b: usize) -> V3 { V3::de(&self.q[7 * b..]) }
    pub fn quat(&self, b: usize) -> Quat { Quat::de(&self.q[7 * b + 3..]) }
    /// Velocidade angular no referencial do corpo.
    pub fn omega(&self, b: usize) -> V3 { self.ii[b].v(self.pi[b]) }

    // ---------- construir ----------
    /// Corpo com massa e tensor de inércia. `w`: velocidade angular no referencial do corpo.
    pub fn corpo(&mut self, massa: Real, inercia: M3, x: V3, q: Quat, v: V3, w: V3) -> usize {
        let fixo = massa.is_infinite();
        self.q.extend(x.0);
        self.q.extend(q.unit().0);
        self.v.push(v);
        self.pi.push(if fixo { V3::ZERO } else { inercia.v(w) });
        self.massa.push(massa);
        self.inercia.push(if fixo { M3::ID } else { inercia });
        self.im.push(1. / massa);
        self.ii.push(if fixo { M3::ZERO } else { inercia.inv() });
        self.f.push(V3::ZERO);
        self.ilha.push(usize::MAX);
        self.calmo.push(0.);
        self.preparado = false;
        self.n() - 1
    }
    /// Muda massa, inércia e estado de um corpo que já existe (peças que se partem).
    #[allow(clippy::too_many_arguments)]
    pub fn redefinir(&mut self, b: usize, massa: Real, inercia: M3, x: V3, q: Quat, v: V3, w: V3) {
        self.acordar(b);
        self.q[7 * b..7 * b + 3].copy_from_slice(&x.0);
        self.q[7 * b + 3..7 * b + 7].copy_from_slice(&q.0);
        self.v[b] = v;
        self.pi[b] = inercia.v(w);
        self.massa[b] = massa;
        self.im[b] = 1. / massa;
        self.inercia[b] = inercia;
        self.ii[b] = inercia.inv();
        self.preparado = false;
    }
    /// Passa um corpo a fixo, noutro sítio. Um corpo fixo com `v` diferente de zero arrasta quem lhe toca (plataformas).
    pub fn congelar(&mut self, b: usize, x: V3, q: Quat) {
        self.redefinir(b, Real::INFINITY, M3::ID, x, q.unit(), V3::ZERO, V3::ZERO);
        (self.im[b], self.ii[b], self.pi[b]) = (0., M3::ZERO, V3::ZERO);
    }
    pub fn dorme(&self, b: usize) -> bool { self.ilha[b] != usize::MAX }
    /// Acorda o corpo e tudo o que dorme com ele. Num corpo fixo, acorda o que está apoiado nele.
    pub fn acordar(&mut self, b: usize) {
        self.calmo[b] = 0.;
        let i = self.ilha[b];
        if i != usize::MAX {
            self.acordar_ilha(i);
        } else if self.im[b] == 0. {
            for i in (0..self.ilhas.len()).rev() {
                if self.ilhas[i].contactos.iter().any(|c| c.a == b || c.b == b) {
                    self.acordar_ilha(i);
                }
            }
        }
    }
    fn acordar_ilha(&mut self, i: usize) {
        let ilha = self.ilhas.swap_remove(i);
        // quem adormeceu em cima desta ilha acorda com ela
        let perto = |c: &Contacto3| ilha.corpos.contains(&c.a) || ilha.corpos.contains(&c.b);
        let vizinhos: Vec<usize> = self.ilhas.iter().filter(|o| o.contactos.iter().any(perto)).map(|o| o.corpos[0]).collect();
        for &c in &ilha.corpos {
            (self.im[c], self.ii[c], self.ilha[c], self.calmo[c]) = (1. / self.massa[c], self.inercia[c].inv(), usize::MAX, 0.);
        }
        if let Some(outra) = self.ilhas.get(i) {
            for &c in &outra.corpos {
                self.ilha[c] = i;
            }
        }
        // os impulsos guardados: a pilha acorda já apoiada, sem dar um salto
        self.contactos.extend(ilha.contactos);
        self.contactos.sort_by_key(|c| c.id);
        self.contactos.dedup_by_key(|c| c.id);
        for b in vizinhos {
            self.acordar(b);
        }
    }
    /// Adormece as ilhas paradas. (Acordar é na deteção, antes de resolver o choque.) Chama-se uma vez por fotograma, só no modo jogo.
    /// Corpos com juntas ou atuadores nunca adormecem.
    pub fn descansar(&mut self, dt: Real) {
        if self.modo != Modo::Jogo || !self.dominios.is_empty() || !self.preparado {
            return;
        }
        let n = self.n();
        for b in 0..n {
            self.calmo[b] = if self.im[b] > 0. && self.quieto(b) { self.calmo[b] + dt } else { 0. };
        }
        if !(0..n).any(|b| self.calmo[b] >= SONO) {
            return;
        }
        let mut pai: Vec<usize> = (0..n).collect();
        let mut fica = vec![false; n];
        for c in &self.contactos {
            if self.im[c.a] > 0. && self.im[c.b] > 0. {
                let (x, y) = (raiz(&mut pai, c.a), raiz(&mut pai, c.b));
                pai[x.max(y)] = x.min(y);
            }
        }
        for a in &self.atuadores {
            for b in a.corpos() {
                if b != FIXO {
                    let r = raiz(&mut pai, b);
                    fica[r] = true;
                }
            }
        }
        for b in 0..n {
            // apoiado em algo que anda (plataforma) também não dorme
            if self.im[b] > 0. && (self.calmo[b] < SONO || self.mec_de[b] != usize::MAX) {
                let r = raiz(&mut pai, b);
                fica[r] = true;
            }
        }
        for c in &self.contactos {
            for (x, y) in [(c.a, c.b), (c.b, c.a)] {
                if self.im[x] > 0. && self.im[y] == 0. && self.v[y].n2() > 0. {
                    let r = raiz(&mut pai, x);
                    fica[r] = true;
                }
            }
        }
        let mut novas: BTreeMap<usize, Ilha> = BTreeMap::new();
        for b in 0..n {
            if self.im[b] > 0. {
                let r = raiz(&mut pai, b);
                if !fica[r] {
                    novas.entry(r).or_default().corpos.push(b);
                }
            }
        }
        if novas.is_empty() {
            return;
        }
        for c in std::mem::take(&mut self.contactos) {
            let dono = if self.im[c.a] > 0. { c.a } else { c.b };
            let r = raiz(&mut pai, dono);
            match novas.get_mut(&r) {
                Some(i) => i.contactos.push(c),
                None => self.contactos.push(c),
            }
        }
        for (_, ilha) in novas {
            for &b in &ilha.corpos {
                (self.im[b], self.ii[b], self.v[b], self.pi[b], self.ilha[b]) = (0., M3::ZERO, V3::ZERO, V3::ZERO, self.ilhas.len());
            }
            self.ilhas.push(ilha);
        }
    }
    fn quieto(&self, b: usize) -> bool { self.v[b].n2() < PARADO.0 * PARADO.0 && self.omega(b).n2() < PARADO.1 * PARADO.1 }
    /// Inversa do tensor de inércia, no referencial do corpo.
    pub fn inversa(&self, b: usize) -> M3 { self.ii[b] }
    pub fn fixo(&mut self, x: V3, q: Quat) -> usize { self.corpo(Real::INFINITY, M3::ID, x, q, V3::ZERO, V3::ZERO) }
    /// Corpo com massa e inércia tiradas da forma (centrada na origem do corpo) e da densidade.
    pub fn solido(&mut self, f: Forma3, densidade: Real, x: V3, q: Quat, v: V3, w: V3) -> usize {
        let (m, _, i) = f.massa();
        let b = self.corpo(m * densidade, i * densidade, x, q, v, w);
        self.formas.push(Forma3 { corpo: b, ..f });
        b
    }
    pub fn junta(&mut self, j: Junta3) -> usize {
        j.corpos().into_iter().filter(|&b| b != FIXO).for_each(|b| self.acordar(b));
        self.juntas.push(j);
        self.ang_j.push([0.; 2]);
        self.reacoes.push([V3::ZERO; 2]);
        self.imp_j.push(V3::ZERO);
        self.vibra = -1.;
        self.preparado = false;
        self.juntas.len() - 1
    }
    pub fn atuador(&mut self, a: Atuador3) -> usize {
        a.corpos().into_iter().filter(|&b| b != FIXO).for_each(|b| self.acordar(b));
        self.atuadores.push(a);
        self.ang_a.push(0.);
        self.impulso_atuadores.push([0.; 2]);
        self.reac_atuadores.push(0.);
        self.atuadores.len() - 1
    }
    /// Tira a junta `i`. As seguintes descem um número.
    pub fn tirar_junta(&mut self, i: usize) {
        self.juntas.remove(i);
        self.ang_j.remove(i);
        self.reacoes.remove(i);
        self.imp_j.remove(i);
        self.preparado = false;
    }
    /// Tira o atuador `i`. Os seguintes descem um número.
    pub fn tirar_atuador(&mut self, i: usize) {
        self.atuadores.remove(i);
        self.ang_a.remove(i);
        self.impulso_atuadores.remove(i);
        self.reac_atuadores.remove(i);
    }
    pub fn poses(&self) -> Poses { Poses::de(&self.q) }
    pub fn zerar_reacoes(&mut self) {
        self.reacoes.fill([V3::ZERO; 2]);
        self.reac_atuadores.fill(0.);
        self.reac_tempo = 0.;
    }
    /// Uma peça leve puxada pelas pontas vibra como uma corda: ω² = força × braço / inércia. É a rigidez geométrica das juntas.
    fn medir_vibracao(&mut self, p: &Poses, h: Real) {
        let mut k = vec![V3::ZERO; self.n()];
        // o que está preso à rotação de outro corpo só vibra com ele: soma-se a inércia do outro nessa direção
        let mut presa = vec![V3::ZERO; self.n()];
        for j in &self.juntas {
            let Junta3::Perp { a, ua, b, ub } = *j else { continue };
            let n = p.rot(a, ua).cruz(p.rot(b, ub));
            for (x, o) in [(a, b), (b, a)].into_iter().filter(|(x, _)| *x != FIXO) {
                let no = p.inv(o, n);
                let i = if o == FIXO || self.im[o] == 0. { 1e30 } else { no.dot(self.inercia[o].v(no)) };
                let e = p.inv(x, n);
                (0..3).for_each(|c| presa[x][c] += e[c] * e[c] * i);
            }
        }
        for (j, f) in self.juntas.iter().zip(&self.imp_j) {
            let (a, ra, b, rb) = match *j {
                Junta3::Rotula { a, ra, b, rb } | Junta3::Barra { a, ra, b, rb, .. } => (a, ra, b, rb),
                Junta3::Plano { a, ra, b, .. } => (a, ra, b, p.local(b, p.ponto(a, ra))),
                _ => continue,
            };
            for (b, r, f) in [(a, ra, *f), (b, rb, -*f)] {
                if b != FIXO && self.im[b] > 0. {
                    let (f, d) = (p.inv(b, f), p.inv(b, f).dot(r));
                    (0..3).for_each(|e| k[b][e] += d - r[e] * f[e]);
                }
            }
        }
        let w2 = (0..k.len()).flat_map(|b| (0..3).map(move |e| (b, e))).map(|(b, e)| k[b][e].abs() / (1. / self.ii[b].0[e][e].max(1e-30) + presa[b][e]) / h).fold(0., Real::max);
        self.vibra = w2.sqrt().max(0.97 * self.vibra);
    }
    /// Soma às reações os impulsos `lam` (um por linha) do mecanismo `m`.
    fn somar_reacoes(&mut self, m: usize, lam: &[Real], p: &Poses) {
        let mec = &self.mec[m];
        let mut k = 0;
        for &j in &mec.juntas {
            let a = self.juntas[j].corpos()[0];
            for (x, l) in lam[k..].iter().zip(&mec.linhas[k..]).take(self.juntas[j].n_linhas()) {
                for i in (0..l.k).filter(|&i| l.b[i] == a) {
                    self.imp_j[j] += l.j[i].0 * *x;
                    if self.medir {
                        self.reacoes[j][0] += l.j[i].0 * *x;
                        self.reacoes[j][1] += p.rot(a, l.j[i].1) * *x;
                    }
                }
            }
            k += self.juntas[j].n_linhas();
        }
    }
    /// A parte das reações que vem dos contactos e atuadores.
    fn somar_reacoes_de(&mut self, r: &[Bloco], p: &Poses) {
        let mut du: U = vec![(V3::ZERO, V3::ZERO); self.n()];
        for b in r {
            self.aplicar(&b.n.l, b.n.imp, &mut du);
            for t in b.atrito.iter().flatten().flat_map(|a| &a.l) {
                self.aplicar(&t.l, t.imp, &mut du);
            }
        }
        for m in 0..self.mec.len() {
            let v: Vec<Real> = self.mec[m].linhas.iter().map(|l| -l.vezes(&du)).collect();
            let y = self.mec[m].s.resolver(&v);
            self.somar_reacoes(m, &y, p);
        }
    }
    pub fn rotula(&mut self, a: usize, b: usize, p: V3) -> usize {
        let s = Poses::de(&self.q);
        self.junta(Junta3::Rotula { a, ra: s.local(a, p), b, rb: s.local(b, p) })
    }
    /// Direção `ua` (mundo) de A sempre perpendicular a `ub` (mundo) de B.
    pub fn perp(&mut self, a: usize, ua: V3, b: usize, ub: V3) {
        let s = Poses::de(&self.q);
        self.junta(Junta3::Perp { a, ua: s.inv(a, ua), b, ub: s.inv(b, ub) });
    }
    /// Dobradiça: roda em torno de `e`, no ponto `p`.
    pub fn revoluta(&mut self, a: usize, b: usize, p: V3, e: V3) -> Eixo {
        self.rotula(a, b, p);
        let (u, e) = (e.perp(), e.unit());
        self.perp(a, e, b, u);
        self.perp(a, e, b, e.cruz(u));
        self.eixo(a, b, e)
    }
    pub fn eixo(&self, a: usize, s: usize, e: V3) -> Eixo { Eixo::novo(&Poses::de(&self.q), a, s, e) }
    fn no_eixo(&mut self, a: usize, b: usize, p: V3, e: V3) {
        let s = Poses::de(&self.q);
        let u = e.perp();
        for n in [u, e.unit().cruz(u)] {
            self.junta(Junta3::Plano { a, ra: s.local(a, p), b, rb: s.local(b, p), n: s.inv(b, n) });
        }
    }
    /// Desliza ao longo de `e`, sem rodar.
    pub fn prismatica(&mut self, a: usize, b: usize, p: V3, e: V3) {
        self.no_eixo(a, b, p, e);
        self.orientacao(a, b);
    }
    /// Desliza e roda em torno de `e` (pistão num cilindro redondo).
    pub fn cilindrica(&mut self, a: usize, b: usize, p: V3, e: V3) {
        self.no_eixo(a, b, p, e);
        let (u, e) = (e.perp(), e.unit());
        self.perp(a, e, b, u);
        self.perp(a, e, b, e.cruz(u));
    }
    /// Cardan: transmite rotação entre dois eixos que podem fazer ângulo.
    pub fn cardan(&mut self, a: usize, ua: V3, b: usize, ub: V3, p: V3) {
        self.rotula(a, b, p);
        self.perp(a, ua, b, ub);
    }
    pub fn orientacao(&mut self, a: usize, b: usize) {
        self.perp(a, V3::X, b, V3::Y);
        self.perp(a, V3::Y, b, V3::Z);
        self.perp(a, V3::Z, b, V3::X);
    }
    pub fn soldar(&mut self, a: usize, b: usize, p: V3) {
        self.rotula(a, b, p);
        self.orientacao(a, b);
    }
    /// Engrena dois veios pelos raios primitivos. Os eixos têm de ter o mesmo suporte.
    pub fn engrenar(&mut self, e1: Eixo, r1: Real, e2: Eixo, r2: Real) -> usize {
        assert_eq!(e1.s, e2.s, "as duas rodas têm de estar apoiadas no mesmo corpo");
        self.junta(Junta3::Engrenagem { e1, r1, e2, r2, c: 0. })
    }
    pub fn dominio<T: Dominio>(&mut self) -> Option<&mut T> { self.dominios.iter_mut().find_map(|d| d.any().downcast_mut()) }
    fn moveis(&self) -> impl Iterator<Item = usize> + '_ { (0..self.n()).filter(|&i| self.massa[i].is_finite()) }

    // ---------- energia e momentos ----------
    pub fn cinetica(&self) -> Real { self.moveis().map(|i| 0.5 * (self.massa[i] * self.v[i].n2() + self.pi[i].dot(self.omega(i)))).sum() }
    /// Velocidades no mundo, como os domínios as veem.
    fn u_mundo(&self, p: &Poses, u: &U) -> Vec<Real> {
        u.iter().enumerate().flat_map(|(i, (v, w))| { let w = p.r[i].v(*w); [v[0], v[1], v[2], w[0], w[1], w[2]] }).collect()
    }
    fn u_atual(&self) -> U { (0..self.n()).map(|i| (self.v[i], self.omega(i))).collect() }
    pub fn potencial(&self) -> Real {
        let u = self.u_mundo(&Poses::de(&self.q), &self.u_atual());
        let v = Vista { dim: 3, q: &self.q, u: &u, massa: &self.massa, t: self.t };
        let g: Real = self.moveis().map(|i| -self.massa[i] * self.gravidade.dot(self.pos(i))).sum();
        g + self.dominios.iter().filter_map(|d| d.potencial(&v)).sum::<Real>()
    }
    pub fn energia(&self) -> Real { self.cinetica() + self.potencial() }
    pub fn momento(&self) -> V3 { self.moveis().fold(V3::ZERO, |s, i| s + self.v[i] * self.massa[i]) }
    pub fn momento_angular(&self) -> V3 {
        self.moveis().fold(V3::ZERO, |s, i| s + self.pos(i).cruz(self.v[i]) * self.massa[i] + self.quat(i).mat().v(self.pi[i]))
    }
    pub fn zerar_contas(&mut self) {
        self.contas = Contas { cinetica: self.cinetica(), potencial: self.potencial(), ..Contas::default() };
        self.e0 = self.contas.cinetica + self.contas.potencial;
    }

    // ---------- gravar e repor ----------
    pub fn gravar(&self) -> Estado3 {
        Estado3 {
            q: self.q.clone(), v: self.v.clone(), pi: self.pi.clone(), t: self.t, contactos: self.contactos.clone(),
            atuadores: self.impulso_atuadores.clone(), ang_j: self.ang_j.clone(), ang_a: self.ang_a.clone(), f: self.f.clone(),
            contas: self.contas, e0: self.e0, dominios: self.dominios.iter().map(|d| d.gravar()).collect(),
            reac: (self.reacoes.clone(), self.reac_atuadores.clone(), self.reac_tempo),
            vibra: self.vibra,
        }
    }
    pub fn repor(&mut self, e: &Estado3) {
        self.q.clone_from(&e.q);
        self.v.clone_from(&e.v);
        self.pi.clone_from(&e.pi);
        self.t = e.t;
        self.contactos.clone_from(&e.contactos);
        self.impulso_atuadores.clone_from(&e.atuadores);
        self.ang_j.clone_from(&e.ang_j);
        self.ang_a.clone_from(&e.ang_a);
        self.f.clone_from(&e.f);
        self.contas = e.contas;
        self.e0 = e.e0;
        self.reacoes.clone_from(&e.reac.0);
        self.reac_atuadores.clone_from(&e.reac.1);
        self.reac_tempo = e.reac.2;
        self.vibra = e.vibra;
        for (d, b) in self.dominios.iter_mut().zip(&e.dominios) {
            d.repor(b);
        }
        self.fatorizar();
    }

    // ---------- mecanismos ----------
    /// Agrupa as juntas, fecha as posições e projeta a velocidade inicial. Devolve os erros que corrigiu.
    pub fn preparar(&mut self) -> (Real, Real) {
        let n = self.n();
        let mut pai: Vec<usize> = (0..n).collect();
        let movel = |b: usize| b != FIXO && self.im[b] > 0.;
        for j in &self.juntas {
            let c: Vec<usize> = j.corpos().into_iter().filter(|&b| movel(b)).collect();
            for k in 1..c.len() {
                let (x, y) = (raiz(&mut pai, c[0]), raiz(&mut pai, c[k]));
                pai[x.max(y)] = x.min(y);
            }
        }
        let mut grupos: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (i, j) in self.juntas.iter().enumerate() {
            if let Some(&b) = j.corpos().iter().find(|&&b| movel(b)) {
                grupos.entry(raiz(&mut pai, b)).or_default().push(i);
            }
        }
        let indice: BTreeMap<usize, usize> = grupos.keys().enumerate().map(|(i, &r)| (r, i)).collect();
        self.mec_de = (0..n).map(|b| indice.get(&raiz(&mut pai, b)).copied().unwrap_or(usize::MAX)).collect();
        self.mec = grupos.into_values().map(|juntas| Mecanismo { juntas, ..Default::default() }).collect();
        self.preparado = true;
        let mut ep: Real = 0.;
        for m in 0..self.mec.len() {
            for it in 0..50 {
                let mut a = self.ang_j.clone();
                let (c, l) = self.linhas(m, &Poses::de(&self.q), &mut a);
                self.ang_j = a;
                let e = maior(c.iter().copied());
                if it == 0 {
                    ep = ep.max(e);
                }
                if e < TOL {
                    break;
                }
                let Some(s) = self.schur(&l, &l, None) else { break };
                for (x, l) in s.resolver(&c).iter().zip(&l) {
                    for i in 0..l.k {
                        let (b, (jl, ja)) = (l.b[i], l.j[i]);
                        let dx = self.pos(b) - jl * (self.im[b] * x);
                        let d = self.ii[b].v(ja) * (-0.5 * x);
                        let q = self.quat(b).vezes(Quat([1., d[0], d[1], d[2]])).unit();
                        self.q[7 * b..7 * b + 3].copy_from_slice(&dx.0);
                        self.q[7 * b + 3..7 * b + 7].copy_from_slice(&q.0);
                    }
                }
            }
        }
        self.fatorizar();
        let mut u = self.u_atual();
        let ev = maior(self.mec.iter().flat_map(|m| m.linhas.iter().map(|l| l.vezes(&u))));
        self.projetar(&mut u);
        self.tomar(&u);
        // um corpo novo a meio da simulação não apaga as contas
        if self.est.passos == 0 {
            self.zerar_contas();
        }
        (ep, ev)
    }
    fn tomar(&mut self, u: &U) {
        for (i, (v, w)) in u.iter().enumerate() {
            self.v[i] = *v;
            self.pi[i] = if self.im[i] > 0. { self.inercia[i].v(*w) } else { V3::ZERO };
        }
    }
    fn linhas(&self, m: usize, p: &Poses, ang: &mut [[Real; 2]]) -> (Vec<Real>, Vec<Linha3>) {
        let (mut c, mut l) = (vec![], vec![]);
        for &j in &self.mec[m].juntas {
            self.juntas[j].linhas(p, &mut ang[j], &mut c, &mut l);
        }
        (c, l)
    }
    pub fn erro_juntas(&self) -> Real {
        let (p, mut a) = (Poses::de(&self.q), self.ang_j.clone());
        (0..self.mec.len()).map(|m| maior(self.linhas(m, &p, &mut a).0.into_iter())).fold(0., Real::max)
    }
    /// J1·A·J0ᵀ. Sem `rot`, A = M⁻¹; com ele, a parte angular é a derivada exata da rotação do passo.
    fn schur(&self, j1: &[Linha3], j0: &[Linha3], rot: Option<(&[M3], Real)>) -> Option<Lu> {
        let n = j1.len();
        let mut a = Vec::with_capacity(n * n);
        for l1 in j1 {
            // J1·A por corpo, uma vez por linha
            let mut e = *l1;
            for i in 0..l1.k {
                let b = l1.b[i];
                e.j[i] = (l1.j[i].0 * self.im[b], if let Some((r, h)) = rot { r[b].tv(l1.j[i].1) * (1. / h) } else { self.ii[b].tv(l1.j[i].1) });
            }
            for l0 in j0 {
                let mut s = 0.;
                for i in 0..e.k {
                    for k in 0..l0.k {
                        if e.b[i] == l0.b[k] {
                            s += e.j[i].0.dot(l0.j[k].0) + e.j[i].1.dot(l0.j[k].1);
                        }
                    }
                }
                a.push(s);
            }
        }
        Lu::nova(a, n, REG)
    }
    fn aplicar(&self, l: &Linha3, k: Real, u: &mut U) {
        for i in 0..l.k {
            let b = l.b[i];
            u[b].0 += l.j[i].0 * (self.im[b] * k);
            u[b].1 += self.ii[b].v(l.j[i].1) * k;
        }
    }
    fn fatorizar(&mut self) {
        let p = Poses::de(&self.q);
        let mut a = std::mem::take(&mut self.ang_j);
        for m in 0..self.mec.len() {
            let l = self.linhas(m, &p, &mut a).1;
            self.mec[m].s = self.schur(&l, &l, None).unwrap_or_default();
            self.mec[m].linhas = l;
        }
        self.ang_j = a;
        self.esquecer_respostas();
    }
    /// Devolve os impulsos aplicados, por mecanismo e por linha.
    fn projetar(&self, u: &mut U) -> Vec<Vec<Real>> {
        self.mec.iter().map(|m| {
            let r: Vec<Real> = m.linhas.iter().map(|l| -l.vezes(u)).collect();
            let x = m.s.resolver(&r);
            for (x, l) in x.iter().zip(&m.linhas) {
                self.aplicar(l, *x, u);
            }
            x
        }).collect()
    }

    // ---------- linhas desiguais ----------
    fn esquecer_respostas(&mut self) {
        if !self.mec.is_empty() {
            self.resp.clear();
            self.resp.resize_with(self.n(), Default::default);
        }
    }
    fn colunas(&self, b: usize) -> Vec<Coluna> {
        let mec = &self.mec[self.mec_de[b]];
        let mut saida: Vec<Coluna> = vec![(b, [V3::ZERO; 6], [V3::ZERO; 6])];
        for x in &mec.linhas {
            for &o in &x.b[..x.k] {
                if !saida.iter().any(|e| e.0 == o) {
                    saida.push((o, [V3::ZERO; 6], [V3::ZERO; 6]));
                }
            }
        }
        for c in 0..6 {
            let e = [V3::X, V3::Y, V3::Z][c % 3];
            let (v, w) = if c < 3 { (e * self.im[b], V3::ZERO) } else { (V3::ZERO, self.ii[b].v(e)) };
            (saida[0].1[c], saida[0].2[c]) = (v, w);
            let r: Vec<Real> = mec.linhas.iter().map(|x| (0..x.k).filter(|&i| x.b[i] == b).map(|i| x.j[i].0.dot(v) + x.j[i].1.dot(w)).sum()).collect();
            for (y, x) in mec.s.resolver(&r).iter().zip(&mec.linhas) {
                for i in 0..x.k {
                    let o = saida.iter_mut().find(|e| e.0 == x.b[i]).unwrap();
                    o.1[c] += x.j[i].0 * (self.im[x.b[i]] * -y);
                    o.2[c] += self.ii[x.b[i]].v(x.j[i].1) * -y;
                }
            }
        }
        saida
    }
    fn desigual(&self, l: Linha3) -> Desigual {
        let mut p = Resposta::default();
        // os corpos da linha ficam à frente, sem pedir memória
        for i in 0..l.k {
            let b = l.b[i];
            let livre = self.mec_de[b] == usize::MAX;
            p.push((b, if livre { l.j[i].0 * self.im[b] } else { V3::ZERO }, if livre { self.ii[b].v(l.j[i].1) } else { V3::ZERO }));
        }
        for i in 0..l.k {
            let b = l.b[i];
            if self.mec_de[b] == usize::MAX {
                continue;
            }
            let (x, y) = l.j[i];
            for (o, v, w) in self.resp[b].get_or_init(|| self.colunas(b)) {
                let junta = |c: &[V3; 6]| c[0] * x[0] + c[1] * x[1] + c[2] * x[2] + c[3] * y[0] + c[4] * y[1] + c[5] * y[2];
                let (v, w) = (junta(v), junta(w));
                if let Some(e) = p.iter_mut().find(|e| e.0 == *o) {
                    e.1 += v;
                    e.2 += w;
                    continue;
                }
                p.push((*o, v, w));
            }
        }
        let d = Self::produto(&l, &p);
        Desigual { l, p, lo: 0., hi: Real::INFINITY, vies: 0., ms: 1., is: 0., d, imp: 0., base: 0. }
    }
    fn produto(l: &Linha3, p: &Resposta) -> Real {
        (0..l.k).map(|i| p.iter().find(|e| e.0 == l.b[i]).map_or(0., |e| l.j[i].0.dot(e.1) + l.j[i].1.dot(e.2))).sum()
    }
    /// Linhas (normal, tangente, tangente) e folga de um contacto.
    fn linhas_contacto(c: &Contacto3, p: &Poses) -> ([Linha3; 3], Real) {
        let (n, g, x) = c.geo(p.x[c.a], &p.r[c.a], p.x[c.b], &p.r[c.b]);
        let t = n.perp();
        let mk = |d: V3| {
            let mut l = Linha3::default();
            for (b, s) in [(c.a, -1.), (c.b, 1.)] {
                l.mais(b, d * s, p.r[b].tv((x - p.x[b]).cruz(d)) * s);
            }
            l
        };
        ([mk(n), mk(t), mk(n.cruz(t))], g)
    }
    /// `imp` e `rol`: impulsos [desta fase, da fase anterior].
    fn atritos(&self, l: &[Linha3; 3], c: &Contacto3, p: &Poses, imp: [V3; 2], rol: [V3; 2]) -> [Option<Atrito>; 2] {
        let par = |l: Linha3, imp: Real, base: Real| Desigual { imp, base, ..self.desigual(l) };
        let desliza = (c.mu != 0.).then(|| {
            let t = [par(l[1], imp[0][1], imp[1][1]), par(l[2], imp[0][2], imp[1][2])];
            let b = Self::produto(&t[0].l, &t[1].p);
            let (m, d) = ((t[0].d + t[1].d) / 2., (t[0].d - t[1].d) / 2.);
            let inv = 1. / (m + (d * d + b * b).sqrt());
            let [x, y] = t;
            Atrito { l: vec![x, y], lim: c.mu, inv }
        });
        let rola = (c.rol != 0.).then(|| {
            let n = c.geo(p.x[c.a], &p.r[c.a], p.x[c.b], &p.r[c.b]).0;
            let e = [n, n.perp(), n.cruz(n.perp())];
            let t: [Desigual; 3] = std::array::from_fn(|k| {
                let mut x = Linha3::default();
                x.mais(c.a, V3::ZERO, -p.r[c.a].tv(e[k]));
                x.mais(c.b, V3::ZERO, p.r[c.b].tv(e[k]));
                par(x, rol[0][k], rol[1][k])
            });
            // Gershgorin: nunca fica abaixo do maior valor próprio
            let m = (0..3).map(|i| (0..3).map(|j| Self::produto(&t[i].l, &t[j].p).abs()).sum()).fold(1e-300, Real::max);
            Atrito { l: t.into(), lim: c.rol, inv: 1. / m }
        });
        [desliza, rola]
    }
    /// Gauss-Seidel projetado; o atrito é projetado no cone (não numa pirâmide).
    fn varrer(&mut self, r: &mut [Bloco], u: &mut U) {
        if r.is_empty() {
            return;
        }
        fn soma(p: &Resposta, x: Real, u: &mut U) {
            for (b, v, w) in p.iter() {
                u[*b].0 += *v * x;
                u[*b].1 += *w * x;
            }
        }
        for b in r.iter() {
            soma(&b.n.p, b.n.imp, u);
            b.atrito.iter().flatten().flat_map(|a| &a.l).for_each(|t| soma(&t.p, t.imp, u));
        }
        let duro = self.modo == Modo::Preciso;
        let (max, tol) = if duro { (20000, 1e-11) } else { (self.iteracoes, 0.) };
        let escala = 1. + maior(u.iter().flat_map(|(v, _)| v.0));
        let mut fim = !duro;
        for it in 0..max {
            let mut erro: Real = 0.;
            for k in 0..r.len() {
                let i = if it % 2 == 0 { k } else { r.len() - 1 - k };
                let b = &mut r[i];
                let l = &mut b.n;
                if l.d > 1e-300 {
                    let v = l.l.vezes(u) + l.vies;
                    let novo = (l.imp - l.ms * v / l.d - l.is * (l.imp + l.base)).clamp(l.lo - l.base, l.hi - l.base);
                    let x = novo - l.imp;
                    if x != 0. {
                        l.imp = novo;
                        soma(&l.p, x, u);
                    }
                    erro = erro.max((x * l.d).abs());
                }
                let lim = (l.imp + l.base).max(0.);
                for a in b.atrito.iter_mut().flatten() {
                    let mut quer = V3::ZERO;
                    for (k, t) in a.l.iter().enumerate() {
                        quer[k] = t.imp + t.base - t.l.vezes(u) * a.inv;
                    }
                    let n = quer.norma();
                    let s = if n > lim * a.lim { lim * a.lim / n } else { 1. };
                    for (k, t) in a.l.iter_mut().enumerate() {
                        let x = quer[k] * s - t.base - t.imp;
                        if x != 0. {
                            t.imp += x;
                            soma(&t.p, x, u);
                        }
                        erro = erro.max((x * t.d).abs());
                    }
                }
            }
            self.est.varrimentos += 1;
            if erro <= tol * escala {
                fim = true;
                break;
            }
        }
        if !fim {
            self.est.falhas += 1;
        }
    }

    fn detetar(&mut self, p: &Poses, h: Real) {
        if self.formas.is_empty() {
            self.contactos.clear();
            return;
        }
        let g = self.gravidade.norma() * h;
        let mut cx: Vec<(V3, V3, Real, usize)> = self.formas.iter().enumerate().map(|(i, f)| {
            let b = f.corpo;
            let m = 0.01 + 1.5 * (self.v[b].norma() + self.omega(b).norma() * f.alcance() + if self.im[b] > 0. { g } else { 0. }) * h;
            let (lo, hi) = f.caixa_mundo(p.x[b], &p.r[b]);
            (lo - v3(m, m, m), hi + v3(m, m, m), m, i)
        }).collect();
        cx.sort_by(|a, b| a.0[0].total_cmp(&b.0[0]).then(a.3.cmp(&b.3)));
        let poses: Vec<Pose> = (0..self.n()).map(|i| Pose { x: p.x[i], r: p.r[i] }).collect();
        let mut novos = Vec::with_capacity(self.contactos.len() + 16);
        let mut mundo = Mundiais::para(self.formas.len());
        for i in 0..cx.len() {
            let ci = &cx[i];
            for cj in &cx[i + 1..] {
                if cj.0[0] > ci.1[0] {
                    break;
                }
                if (1..3).any(|k| cj.0[k] > ci.1[k] || ci.0[k] > cj.1[k]) {
                    continue;
                }
                let (x, y) = (ci.3.min(cj.3), ci.3.max(cj.3));
                let (a, b) = (&self.formas[x], &self.formas[y]);
                if a.corpo == b.corpo || a.grupo & b.mascara == 0 || b.grupo & a.mascara == 0 {
                    continue;
                }
                if !self.sem_choque.is_empty() && self.sem_choque.binary_search(&(a.corpo.min(b.corpo), a.corpo.max(b.corpo))).is_ok() {
                    continue;
                }
                if self.im[a.corpo] + self.im[b.corpo] == 0. {
                    // uma plataforma que chega a um corpo adormecido acorda-o
                    for (x, y) in [(a.corpo, b.corpo), (b.corpo, a.corpo)] {
                        if self.ilha[x] != usize::MAX && self.ilha[y] == usize::MAX && self.v[y].n2() > 0. {
                            self.tocados.push(x);
                        }
                    }
                    continue;
                }
                colidir3_com(&self.formas, x, y, &poses[a.corpo], &poses[b.corpo], ci.2 + cj.2, &mut novos, &mut mundo);
            }
        }
        for m in &self.malhas {
            let fm = &self.formas[m.forma];
            for c in &cx {
                let f = &self.formas[c.3];
                if self.im[f.corpo] > 0. && f.grupo & fm.mascara != 0 {
                    m.contactos(&self.formas, &poses[fm.corpo], c.3, &poses[f.corpo], c.2, &mut novos);
                }
            }
        }
        novos.sort_by_key(|c| c.id);
        if !self.ilhas.is_empty() {
            for c in &novos {
                for (x, y) in [(c.a, c.b), (c.b, c.a)] {
                    if self.dorme(x) && self.im[y] > 0. && !self.quieto(y) {
                        self.tocados.push(x);
                    }
                }
            }
        }
        // as duas listas estão pela mesma ordem: anda-se nas duas ao mesmo tempo
        let mut k = 0;
        for c in &mut novos {
            while k < self.contactos.len() && self.contactos[k].id < c.id {
                k += 1;
            }
            // com o mesmo id repetido vale o último
            let mut j = k;
            while j < self.contactos.len() && self.contactos[j].id == c.id {
                let a = &self.contactos[j];
                (c.d1, c.d2, c.r1, c.r2) = (a.d1, a.d2, a.r1, a.r2);
                j += 1;
            }
        }
        self.contactos = novos;
    }

    /// Forças (f, binário no corpo) totais e só as externas.
    fn forcas(&self, q: &[Real], p: &Poses, u: &U, t: Real, conserv: &[bool]) -> (U, U) {
        let n = self.n();
        let uw = self.u_mundo(p, u);
        let v = Vista { dim: 3, q, u: &uw, massa: &self.massa, t };
        let (mut f, mut e) = (vec![0.; 6 * n], vec![0.; 6 * n]);
        for (d, &c) in self.dominios.iter().zip(conserv) {
            d.forcas(&v, &mut Forcas { dim: 3, f: if c { &mut f } else { &mut e } });
        }
        let par = |f: &[Real], i: usize| (V3::de(&f[6 * i..]), p.r[i].tv(V3::de(&f[6 * i + 3..])));
        let ext: U = (0..n).map(|i| {
            let (a, b) = par(&e, i);
            self.aplicadas.get(i).filter(|_| self.im[i] > 0.).map_or((a, b), |(fo, bi)| (a + *fo, b + p.r[i].tv(*bi)))
        }).collect();
        let tot = (0..n).map(|i| {
            let (a, b) = par(&f, i);
            let g = if self.im[i] > 0. { self.gravidade * self.massa[i] } else { V3::ZERO };
            (a + g + ext[i].0, b + ext[i].1)
        }).collect();
        (tot, ext)
    }
    fn empurrar(&self, u: &U, f: &U, k: Real) -> U {
        (0..self.n()).map(|i| (u[i].0 + f[i].0 * (k * self.im[i]), u[i].1 + self.ii[i].v(f[i].1) * k)).collect()
    }
    fn guardar(&mut self, r: &[Bloco], na: usize, fase: usize, a: &U, b: &U) {
        for (k, bl) in r.iter().enumerate() {
            let w = |l: &Desigual| l.imp * 0.5 * (l.l.vezes(a) + l.l.vezes(b));
            if k < na {
                self.impulso_atuadores[bl.dono][fase] = bl.n.imp;
                self.reac_atuadores[bl.dono] += bl.n.imp;
                self.contas.externo += w(&bl.n);
            } else {
                let mut d = v3(bl.n.imp, 0., 0.);
                self.contas.contacto += w(&bl.n);
                let mut rol = V3::ZERO;
                for (a, o, k) in [(&bl.atrito[0], &mut d, 1), (&bl.atrito[1], &mut rol, 0)] {
                    for (i, t) in a.iter().flat_map(|a| &a.l).enumerate() {
                        o[i + k] = t.imp;
                        self.contas.contacto += w(t);
                    }
                }
                let c = &mut self.contactos[bl.dono];
                *(if fase == 0 { &mut c.d1 } else { &mut c.d2 }) = d;
                *(if fase == 0 { &mut c.r1 } else { &mut c.r2 }) = rol;
            }
        }
    }

    /// Um passo de duração `h`. Em caso de erro o estado fica a meio: usa `avancar`, ou grava e repõe.
    pub fn passo(&mut self, h: Real) -> Result<(), String> {
        if !self.preparado {
            self.preparar();
        }
        let n = self.n();
        let (q0, p0) = (self.q.clone(), Poses::de(&self.q));
        self.detetar(&p0, h);
        // o que dorme acorda antes do choque: senão a bola batia numa parede
        if !self.tocados.is_empty() {
            for b in std::mem::take(&mut self.tocados) {
                self.acordar(b);
            }
            self.detetar(&p0, h);
        }
        let u0 = self.u_atual();
        let conserv: Vec<bool> = {
            let uw = self.u_mundo(&p0, &u0);
            let v = Vista { dim: 3, q: &q0, u: &uw, massa: &self.massa, t: self.t };
            self.dominios.iter().map(|d| d.potencial(&v).is_some()).collect()
        };
        let trabalho = |f: &U, a: &U, b: &U| -> Real { (0..n).map(|i| (f[i].0.dot(a[i].0 + b[i].0) + f[i].1.dot(a[i].1 + b[i].1)) * 0.25 * h).sum() };

        // ---------- fase 1 ----------
        let (f0, e0) = self.forcas(&q0, &p0, &u0, self.t, &conserv);
        let mut u = self.empurrar(&u0, &f0, 0.5 * h);
        let lam = self.projetar(&mut u);
        self.imp_j.fill(V3::ZERO);
        lam.iter().enumerate().for_each(|(m, x)| self.somar_reacoes(m, x, &p0));
        // mola implícita: uma força de cada fase é ½h·(k·(x + h·v) + c·v), estável com qualquer rigidez
        let mola = |d: &mut Desigual, x: Real, k: Real, am: Real, min: Real, max: Real| {
            let s = am + h * k;
            if s <= 0. || d.d <= 1e-300 {
                (d.lo, d.hi) = (0., 0.);
            } else {
                let g = 2. / (h * s);
                (d.vies, d.ms, d.is) = (k * x / s, d.d / (d.d + g), g / (d.d + g));
                (d.lo, d.hi) = (min * h / 2., max * h / 2.);
            }
        };
        let jogo = self.modo == Modo::Jogo;
        let om = 2. * PI * (0.125 / h).min(30.);
        let a1 = 20. + h * om;
        let a2 = h * om * a1;
        let lei = |g: Real| {
            if g > 0. || !jogo { (g / h, 1., 0.) } else { ((om / a1 * g).max(-3.), a2 / (1. + a2), 1. / (1. + a2)) }
        };
        let mut r: Vec<Bloco> = vec![];
        for i in 0..self.atuadores.len() {
            let a = self.atuadores[i].linha(&p0, &mut self.ang_a[i]);
            let mut d = self.desigual(a.l);
            d.imp = self.impulso_atuadores[i][0];
            if a.batente {
                (d.vies, d.ms, d.is) = lei(a.x);
            } else if let Some((k, am)) = a.mola {
                mola(&mut d, a.x, k, am, a.min, a.max);
                d.imp = d.imp.clamp(d.lo, d.hi);
            } else {
                (d.vies, d.lo, d.hi) = (-a.x, a.min * h / 2., a.max * h / 2.);
                d.imp = d.imp.clamp(d.lo, d.hi);
            }
            r.push(Bloco { n: d, atrito: [None, None], dono: i });
        }
        let na = r.len();
        for i in 0..self.contactos.len() {
            let c = self.contactos[i];
            (self.contactos[i].d1, self.contactos[i].r1) = (V3::ZERO, V3::ZERO);
            let (l, g) = Self::linhas_contacto(&c, &p0);
            if self.formas[c.fa].sensor || self.formas[c.fb].sensor || (self.sem_abertos && g > 1e-9) {
                continue;
            }
            self.est.penetracao_max = self.est.penetracao_max.max(-g);
            let mut d = self.desigual(l[0]);
            (d.vies, d.ms, d.is) = lei(g);
            d.imp = c.d1[0];
            r.push(Bloco { n: d, atrito: self.atritos(&l, &c, &p0, [c.d1, V3::ZERO], [c.r1, V3::ZERO]), dono: i });
        }
        self.varrer(&mut r, &mut u);
        if self.medir {
            self.somar_reacoes_de(&r, &p0);
        }

        // rotação exata + Newton das juntas
        let mut q1 = q0.clone();
        let mut fr = self.f.clone();
        let mut rot = vec![M3::ZERO; n];
        let rodar = |i: usize, u: &U, q1: &mut [Real], fr: &mut [V3], rot: &mut [M3]| -> bool {
            if self.im[i] == 0. {
                return true;
            }
            let x = V3::de(&q0[7 * i..]) + u[i].0 * h;
            let a = self.inercia[i].v(u[i].1) * h;
            let Some((f, m)) = moser_veselov(&self.inercia[i], a, fr[i]).or_else(|| moser_veselov(&self.inercia[i], a, V3::ZERO)) else { return false };
            fr[i] = f;
            rot[i] = m * h;
            let q = Quat::de(&q0[7 * i + 3..]).vezes(Quat([(1. - f.n2()).sqrt(), f[0], f[1], f[2]])).unit();
            q1[7 * i..7 * i + 3].copy_from_slice(&x.0);
            q1[7 * i + 3..7 * i + 7].copy_from_slice(&q.0);
            true
        };
        let mut ok = (0..n).all(|i| rodar(i, &u, &mut q1, &mut fr, &mut rot));
        let mut p1 = Poses::de(&q1);
        let mut ang = self.ang_j.clone();
        let mut novos = Vec::with_capacity(self.mec.len());
        let mut its = 0;
        let mut fecho = vec![];
        for m in 0..self.mec.len() {
            let corpos: Vec<usize> = (0..n).filter(|&b| self.mec_de[b] == m).collect();
            let mut it = 0;
            while ok {
                let (c, l1) = self.linhas(m, &p1, &mut ang);
                let e = maior(c.iter().copied());
                if e < TOL {
                    novos.push(l1);
                    break;
                }
                it += 1;
                // Δq = h·(M⁻¹Jᵀδ) na translação e rot·Jᵀδ na rotação
                let s = if it > 20 || !e.is_finite() { None } else { self.schur(&l1, &self.mec[m].linhas, Some((&rot, h))) };
                let Some(s) = s else {
                    ok = false;
                    break;
                };
                let x: Vec<Real> = s.resolver(&c).iter().map(|x| -x / h).collect();
                for (x, l) in x.iter().zip(&self.mec[m].linhas) {
                    self.aplicar(l, *x, &mut u);
                }
                fecho.push((m, x));
                for &b in &corpos {
                    ok &= rodar(b, &u, &mut q1, &mut fr, &mut rot);
                    p1.x[b] = V3::de(&q1[7 * b..]);
                    p1.r[b] = Quat::de(&q1[7 * b + 3..]).mat();
                }
            }
            its += it;
        }
        fecho.iter().for_each(|(m, x)| self.somar_reacoes(*m, x, &p0));
        self.est.newton += its;
        if !ok || q1.iter().any(|x| !x.is_finite()) {
            self.est.falhas += 1;
            return Err(format!("o passo não fecha em t={:.6}: passo demasiado grande para a rotação ou para as juntas", self.t));
        }
        self.contas.externo += trabalho(&e0, &u0, &u);
        self.guardar(&r, na, 0, &u0, &u);
        // momento angular visto no referencial novo
        let um: U = (0..n).map(|i| {
            let f = fr[i];
            let rf = Quat([(1. - f.n2()).sqrt(), f[0], f[1], f[2]]).mat();
            (u[i].0, if self.im[i] > 0. { self.ii[i].v(rf.tv(self.inercia[i].v(u[i].1))) } else { V3::ZERO })
        }).collect();

        // ---------- posição fechada ----------
        self.f = fr;
        self.ang_j = ang;
        self.q.clone_from(&q1);
        for (m, l) in novos.into_iter().enumerate() {
            self.mec[m].s = self.schur(&l, &l, None).unwrap_or_default();
            self.mec[m].linhas = l;
        }
        self.esquecer_respostas();
        if !self.dominios.is_empty() {
            let (ua, ub) = (self.u_mundo(&p0, &u0), self.u_mundo(&p1, &um));
            let mut dom = std::mem::take(&mut self.dominios);
            for d in &mut dom {
                d.avancar(
                    &Vista { dim: 3, q: &q0, u: &ua, massa: &self.massa, t: self.t },
                    &Vista { dim: 3, q: &q1, u: &ub, massa: &self.massa, t: self.t + h },
                    h,
                );
            }
            self.dominios = dom;
        }

        // ---------- fase 2 ----------
        r.clear();
        for i in 0..self.atuadores.len() {
            let a = self.atuadores[i].linha(&p1, &mut self.ang_a[i]);
            let [d1, d2] = self.impulso_atuadores[i];
            self.impulso_atuadores[i][1] = 0.;
            if a.batente && d1 <= 0. {
                continue;
            }
            let mut d = self.desigual(a.l);
            if a.batente {
                d.base = d1;
                d.imp = d2.max(-d1);
            } else if let Some((k, am)) = a.mola {
                mola(&mut d, a.x, k, am, a.min, a.max);
                d.imp = d2.clamp(d.lo, d.hi);
            } else {
                (d.vies, d.lo, d.hi) = (-a.x, a.min * h / 2., a.max * h / 2.);
                d.imp = d2.clamp(d.lo, d.hi);
            }
            r.push(Bloco { n: d, atrito: [None, None], dono: i });
        }
        let na = r.len();
        let limiar = if jogo { 1. } else { (2. * self.gravidade.norma() * h).max(1e-9) };
        for i in 0..self.contactos.len() {
            let c = self.contactos[i];
            (self.contactos[i].d2, self.contactos[i].r2) = (V3::ZERO, V3::ZERO);
            if c.d1[0] <= 0. {
                continue;
            }
            let (l, _) = Self::linhas_contacto(&c, &p1);
            let vn0 = Self::linhas_contacto(&c, &p0).0[0].vezes(&u0);
            let mut d = self.desigual(l[0]);
            if vn0 < -limiar {
                d.vies = c.e * vn0;
            }
            d.base = c.d1[0];
            d.imp = c.d2[0].max(-d.base);
            r.push(Bloco { n: d, atrito: self.atritos(&l, &c, &p1, [c.d2, c.d1], [c.r2, c.r1]), dono: i });
        }
        let voltas = if self.dominios.iter().any(|d| d.depende_da_velocidade()) { 4 } else { 1 };
        let mut u1 = um.clone();
        let mut e1 = vec![];
        let mut lam = vec![];
        for _ in 0..voltas {
            let (f, e) = self.forcas(&q1, &p1, &u1, self.t + h, &conserv);
            u1 = self.empurrar(&um, &f, 0.5 * h);
            e1 = e;
            lam = self.projetar(&mut u1);
            self.varrer(&mut r, &mut u1);
        }
        lam.iter().enumerate().for_each(|(m, x)| self.somar_reacoes(m, x, &p1));
        if self.medir {
            self.somar_reacoes_de(&r, &p1);
        }
        if h > 1e-6 && !self.juntas.is_empty() {
            self.medir_vibracao(&p1, h);
        }
        self.reac_tempo += h;
        self.contas.externo += trabalho(&e1, &um, &u1);
        self.guardar(&r, na, 1, &um, &u1);
        self.tomar(&u1);
        self.t += h;
        self.est.passos += 1;
        self.contas.cinetica = self.cinetica();
        self.contas.potencial = self.potencial();
        self.contas.residuo = self.contas.cinetica + self.contas.potencial - self.e0 - self.contas.externo - self.contas.contacto;
        Ok(())
    }

    /// Passo de 4.ª ordem (Yoshida). Só para sistemas conservativos sem contacto.
    pub fn passo4(&mut self, h: Real) -> Result<(), String> {
        let c = libm::cbrt(2.);
        let w1 = 1. / (2. - c);
        self.passo(w1 * h)?;
        self.passo(-c * w1 * h)?;
        self.passo(w1 * h)
    }
    pub fn passo_maximo(&self) -> Real {
        let lim = if self.modo == Modo::Jogo { 0.65 } else { 0.08 };
        let w = (0..self.n()).map(|i| self.omega(i).norma()).fold(1e-9, Real::max);
        let u = self.u_mundo(&Poses::de(&self.q), &self.u_atual());
        let v = Vista { dim: 3, q: &self.q, u: &u, massa: &self.massa, t: self.t };
        // acima de 2 / ω a corrente esticada ganhava energia sozinha
        let k = if self.modo == Modo::Jogo { VIBRA.0 } else { VIBRA.1 };
        // com juntas novas a tensão ainda não se sabe: o primeiro passo é curto
        let corda = if self.vibra < 0. { 1e-3 } else { (k / self.vibra.max(1e-9)).max(5e-4) };
        self.dominios.iter().map(|d| d.passo_maximo(&v)).fold(corda.min(lim / w), Real::min)
    }
    /// Avança `dt` escolhendo os subpassos. No modo preciso localiza o instante de cada choque.
    pub fn avancar(&mut self, dt: Real) -> Result<(), String> {
        if !self.preparado {
            self.preparar();
        }
        let base = if self.modo == Modo::Jogo { dt / 4. } else { dt };
        let n = (dt / base.min(self.passo_maximo())).ceil().max(1.) as usize;
        for _ in 0..n {
            self.passo_seguro(dt / n as Real, 0)?;
        }
        Ok(())
    }
    pub fn passo_seguro(&mut self, h: Real, nivel: u32) -> Result<(), String> {
        let ini = self.gravar();
        let choques = self.modo == Modo::Preciso && !self.formas.is_empty();
        match if choques { self.passo_com_choques(h) } else { self.passo(h) } {
            Ok(()) => Ok(()),
            Err(e) => {
                self.repor(&ini);
                if nivel >= 8 {
                    return Err(e);
                }
                self.passo_seguro(h / 2., nivel + 1)?;
                self.passo_seguro(h / 2., nivel + 1)
            }
        }
    }
    /// Voo até ~1e-10 m do contacto, depois um choque quase instantâneo (ver o 2D).
    fn passo_com_choques(&mut self, h: Real) -> Result<(), String> {
        let folga = |s: &Self, c: &Contacto3| {
            let m = |b: usize| (s.pos(b), s.quat(b).mat());
            let ((xa, ra), (xb, rb)) = (m(c.a), m(c.b));
            c.geo(xa, &ra, xb, &rb).1
        };
        let mut resta = h;
        for _ in 0..8 {
            let ini = self.gravar();
            self.detetar(&Poses::de(&self.q), resta);
            let abertos: Vec<Contacto3> = self.contactos.iter().filter(|c| folga(self, c) > 1e-9).copied().collect();
            self.repor(&ini);
            self.passo(resta)?;
            if !self.contactos.iter().any(|c| c.d1[0] > 0. && abertos.iter().any(|a| a.id == c.id)) {
                return Ok(());
            }
            let voo = |s: &mut Self, x: Real| -> Result<Real, String> {
                s.repor(&ini);
                if x > 0. {
                    s.sem_abertos = true;
                    let r = s.passo(x);
                    s.sem_abertos = false;
                    r?;
                }
                Ok(abertos.iter().map(|c| folga(s, c)).fold(Real::INFINITY, Real::min))
            };
            let (mut a, mut b) = (0., resta);
            let (mut ga, mut gb) = (voo(self, 0.)?, voo(self, resta)?);
            if gb > 0. {
                return Ok(());
            }
            for i in 0..60 {
                let c = if i % 3 == 2 { 0.5 * (a + b) } else { a + (b - a) * ((ga - 1e-10) / (ga - gb)).clamp(0., 1.) };
                let g = voo(self, c)?;
                if g > 0. {
                    (a, ga) = (c, g);
                } else {
                    (b, gb) = (c, g);
                }
                if (g > 0. && g < 2e-10) || b - a < 1e-15 * h {
                    break;
                }
            }
            voo(self, a)?;
            let choque = (resta - a).min(1e-9);
            if choque > 0. {
                self.passo(choque)?;
            }
            resta -= a + choque;
            if resta <= 0. {
                return Ok(());
            }
        }
        self.passo(resta)
    }
}
