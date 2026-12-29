//! Mundo 2D. Um só passo de duas fases (RATTLE com contacto e atrito, Breuling et al. 2024) para os dois modos.
//! Estado por corpo: q = [x, y, θ] (θ acumula voltas), u = [vx, vy, ω].
use crate::colisao2::*;
use crate::dominio::*;
pub use crate::juntas2::*;
use crate::linear::Lu;
use crate::mat::*;
use crate::{Modo, Real, FIXO};
use std::collections::BTreeMap;

const REG: Real = 1e-11;
const TOL: Real = 1e-12;

/// Conjunto de corpos ligados por juntas, resolvido de uma vez por solver direto.
#[derive(Clone, Default)]
struct Mecanismo {
    juntas: Vec<usize>,
    linhas: Vec<Linha>,
    s: Lu,
}

/// Linha desigual (contacto, atrito, motor, batente) com a resposta do mundo a um impulso unitário.
struct Desigual {
    l: Linha,
    /// M⁻¹·Jᵀ já com a reação das juntas.
    p: Vec<(usize, [Real; 3])>,
    lo: Real,
    hi: Real,
    vies: Real,
    ms: Real,
    is: Real,
    d: Real,
    imp: Real,
    /// Impulso já dado na fase 1: os limites aplicam-se ao total.
    base: Real,
    /// Atrito: (linha normal, μ).
    atrito: Option<(usize, Real)>,
    contacto: bool,
    /// Índice do contacto ou do atuador.
    dono: usize,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Estatisticas {
    pub passos: usize,
    pub newton: usize,
    pub varrimentos: usize,
    /// Passos em que algum solver não chegou à tolerância.
    pub falhas: usize,
    pub penetracao_max: Real,
}

#[derive(Clone)]
pub struct Estado2 {
    pub q: Vec<Real>,
    pub u: Vec<Real>,
    pub t: Real,
    contactos: Vec<Contacto2>,
    atuadores: Vec<P2>,
    contas: Contas,
    e0: Real,
    dominios: Vec<Vec<Real>>,
}

pub struct Mundo2 {
    pub q: Vec<Real>,
    pub u: Vec<Real>,
    pub massa: Vec<Real>,
    pub inercia: Vec<Real>,
    w: Vec<Real>,
    pub gravidade: P2,
    pub formas: Vec<Forma2>,
    pub juntas: Vec<Junta2>,
    pub atuadores: Vec<Atuador2>,
    /// Impulsos dos atuadores no último passo (fase 1, fase 2).
    pub impulso_atuadores: Vec<P2>,
    pub dominios: Vec<Box<dyn Dominio>>,
    pub modo: Modo,
    pub iteracoes: usize,
    pub t: Real,
    pub contactos: Vec<Contacto2>,
    pub contas: Contas,
    pub est: Estatisticas,
    e0: Real,
    mec: Vec<Mecanismo>,
    mec_de: Vec<usize>,
    preparado: bool,
    /// Ignora contactos ainda abertos: usado para localizar o instante do choque.
    sem_abertos: bool,
}

fn raiz(p: &mut [usize], mut i: usize) -> usize {
    while p[i] != i {
        p[i] = p[p[i]];
        i = p[i];
    }
    i
}
fn maior(v: impl Iterator<Item = Real>) -> Real { v.fold(0., |a, x| a.max(x.abs())) }

impl Mundo2 {
    pub fn novo(modo: Modo) -> Mundo2 {
        Mundo2 {
            q: vec![],
            u: vec![],
            massa: vec![],
            inercia: vec![],
            w: vec![],
            gravidade: [0., -9.81],
            formas: vec![],
            juntas: vec![],
            atuadores: vec![],
            impulso_atuadores: vec![],
            dominios: vec![],
            modo,
            iteracoes: 4,
            t: 0.,
            contactos: vec![],
            contas: Contas::default(),
            est: Estatisticas::default(),
            e0: 0.,
            mec: vec![],
            mec_de: vec![],
            preparado: false,
            sem_abertos: false,
        }
    }
    pub fn n(&self) -> usize { self.massa.len() }

    // ---------- construir ----------
    /// Corpo com massa e inércia dadas. Massa infinita = fixo.
    pub fn corpo(&mut self, massa: Real, inercia: Real, q: [Real; 3], u: [Real; 3]) -> usize {
        self.q.extend(q);
        self.u.extend(u);
        self.massa.push(massa);
        self.inercia.push(inercia);
        self.w.extend([1. / massa, 1. / massa, 1. / inercia]);
        self.preparado = false;
        self.n() - 1
    }
    pub fn fixo(&mut self, q: [Real; 3]) -> usize { self.corpo(Real::INFINITY, Real::INFINITY, q, [0.; 3]) }
    /// Corpo com massa tirada da forma e da densidade (kg/m²). A forma deve estar centrada na origem do corpo.
    pub fn solido(&mut self, forma: Forma2, densidade: Real, q: [Real; 3], u: [Real; 3]) -> usize {
        let (a, i, _) = forma.massa();
        let b = self.corpo(a * densidade, i * densidade, q, u);
        self.formas.push(Forma2 { corpo: b, ..forma });
        b
    }
    pub fn mudar_massa(&mut self, b: usize, massa: Real, inercia: Real) {
        self.massa[b] = massa;
        self.inercia[b] = inercia;
        self.w[3 * b..3 * b + 3].copy_from_slice(&[1. / massa, 1. / massa, 1. / inercia]);
        self.preparado = false;
    }
    pub fn junta(&mut self, j: Junta2) -> usize {
        self.juntas.push(j);
        self.preparado = false;
        self.juntas.len() - 1
    }
    pub fn atuador(&mut self, a: Atuador2) -> usize {
        self.atuadores.push(a);
        self.impulso_atuadores.push([0.; 2]);
        self.atuadores.len() - 1
    }
    /// Pino num ponto do mundo, com os corpos na posição atual.
    pub fn pino(&mut self, a: usize, b: usize, p: P2) -> usize {
        let (ra, rb) = (self.local(a, p), self.local(b, p));
        self.junta(Junta2::Pino { a, ra, b, rb })
    }
    /// Mantém o ângulo atual entre dois corpos.
    pub fn angulo_fixo(&mut self, a: usize, b: usize) -> usize { self.razao([(a, 1.), (b, -1.), (FIXO, 0.)]) }
    /// Mantém Σ kᵢ·θᵢ no valor atual.
    pub fn razao(&mut self, t: [(usize, Real); 3]) -> usize {
        let c = t.iter().map(|&(b, k)| k * ang(&self.q, b)).sum();
        self.junta(Junta2::Razao { t, c })
    }
    pub fn soldar(&mut self, a: usize, b: usize, p: P2) {
        self.pino(a, b, p);
        self.angulo_fixo(a, b);
    }
    /// A desliza sobre B na direção `e` do mundo, sem rodar em relação a B.
    pub fn prismatica(&mut self, a: usize, b: usize, p: P2, e: P2) {
        let n = rodar2(-ang(&self.q, b), [-e[1], e[0]]);
        let (ra, rb) = (self.local(a, p), self.local(b, p));
        self.junta(Junta2::Reta { a, ra, b, rb, n });
        self.angulo_fixo(a, b);
    }
    /// Engrena as rodas `a` e `b` (raios primitivos) apoiadas em `suporte`. `interna`: `b` tem dentes por dentro.
    pub fn engrenar(&mut self, a: usize, ra: Real, b: usize, rb: Real, suporte: usize, interna: bool) -> usize {
        let rb = if interna { -rb } else { rb };
        self.razao([(a, ra), (b, rb), (suporte, -(ra + rb))])
    }
    /// Ponto do mundo visto pelo corpo.
    pub fn local(&self, b: usize, p: P2) -> P2 {
        if b == FIXO { p } else { rodar2(-self.q[3 * b + 2], sub(p, [self.q[3 * b], self.q[3 * b + 1]])) }
    }
    pub fn dominio<T: Dominio>(&mut self) -> Option<&mut T> { self.dominios.iter_mut().find_map(|d| d.any().downcast_mut()) }
    pub fn dominio_ref<T: Dominio>(&self) -> Option<&T> { self.dominios.iter().find_map(|d| d.any_ref().downcast_ref()) }
    fn vista<'a>(&'a self, q: &'a [Real], u: &'a [Real], t: Real) -> Vista<'a> { Vista { dim: 2, q, u, massa: &self.massa, t } }
    fn moveis(&self) -> impl Iterator<Item = usize> + '_ { (0..self.n()).filter(|&i| self.massa[i].is_finite()) }

    // ---------- energia e momentos ----------
    pub fn cinetica(&self) -> Real {
        (0..self.n()).map(|i| {
            let u = &self.u[3 * i..3 * i + 3];
            let t = if self.massa[i].is_finite() { self.massa[i] * (u[0] * u[0] + u[1] * u[1]) } else { 0. };
            let r = if self.inercia[i].is_finite() { self.inercia[i] * u[2] * u[2] } else { 0. };
            0.5 * (t + r)
        }).sum()
    }
    pub fn potencial(&self) -> Real {
        let v = self.vista(&self.q, &self.u, self.t);
        let g: Real = self.moveis().map(|i| -self.massa[i] * dot(self.gravidade, [self.q[3 * i], self.q[3 * i + 1]])).sum();
        g + self.dominios.iter().filter_map(|d| d.potencial(&v)).sum::<Real>()
    }
    pub fn energia(&self) -> Real { self.cinetica() + self.potencial() }
    pub fn momento(&self) -> P2 {
        self.moveis().fold([0.; 2], |p, i| som(p, esc([self.u[3 * i], self.u[3 * i + 1]], self.massa[i])))
    }
    /// Momento angular total em torno da origem.
    pub fn momento_angular(&self) -> Real {
        self.moveis().map(|i| {
            let (q, u) = (&self.q[3 * i..3 * i + 3], &self.u[3 * i..3 * i + 3]);
            self.massa[i] * (q[0] * u[1] - q[1] * u[0]) + if self.inercia[i].is_finite() { self.inercia[i] * u[2] } else { 0. }
        }).sum()
    }
    pub fn zerar_contas(&mut self) {
        self.contas = Contas { cinetica: self.cinetica(), potencial: self.potencial(), ..Contas::default() };
        self.e0 = self.contas.cinetica + self.contas.potencial;
    }

    // ---------- gravar e repor ----------
    pub fn gravar(&self) -> Estado2 {
        Estado2 {
            q: self.q.clone(),
            u: self.u.clone(),
            t: self.t,
            contactos: self.contactos.clone(),
            atuadores: self.impulso_atuadores.clone(),
            contas: self.contas,
            e0: self.e0,
            dominios: self.dominios.iter().map(|d| d.gravar()).collect(),
        }
    }
    pub fn repor(&mut self, e: &Estado2) {
        self.q.clone_from(&e.q);
        self.u.clone_from(&e.u);
        self.t = e.t;
        self.contactos.clone_from(&e.contactos);
        self.impulso_atuadores.clone_from(&e.atuadores);
        self.contas = e.contas;
        self.e0 = e.e0;
        for (d, b) in self.dominios.iter_mut().zip(&e.dominios) {
            d.repor(b);
        }
        self.fatorizar();
    }

    // ---------- mecanismos ----------
    /// Agrupa as juntas por componente ligada, fecha as posições e projeta a velocidade inicial.
    /// Devolve o maior erro de posição e de velocidade que foi preciso corrigir.
    pub fn preparar(&mut self) -> (Real, Real) {
        let n = self.n();
        let mut pai: Vec<usize> = (0..n).collect();
        let movel = |b: usize| b != FIXO && (self.w[3 * b] > 0. || self.w[3 * b + 2] > 0.);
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
        // fechar as posições sem criar velocidade
        let mut ep: Real = 0.;
        for m in 0..self.mec.len() {
            for it in 0..50 {
                let (c, l) = self.linhas(m, &self.q);
                let e = maior(c.iter().copied());
                if it == 0 {
                    ep = ep.max(e);
                }
                if e < TOL {
                    break;
                }
                let Some(s) = self.schur(&l, &l) else { break };
                for (x, l) in s.resolver(&c).iter().zip(&l) {
                    l.aplicar(&self.w, -x, &mut self.q);
                }
            }
        }
        self.fatorizar();
        let ev = maior(self.mec.iter().flat_map(|m| m.linhas.iter().map(|l| l.vezes(&self.u))));
        let mut u = std::mem::take(&mut self.u);
        self.projetar(&mut u);
        self.u = u;
        if self.est.passos == 0 {
            self.zerar_contas();
        }
        (ep, ev)
    }
    fn linhas(&self, m: usize, q: &[Real]) -> (Vec<Real>, Vec<Linha>) {
        let (mut c, mut l) = (vec![], vec![]);
        for &j in &self.mec[m].juntas {
            self.juntas[j].linhas(q, &mut c, &mut l);
        }
        (c, l)
    }
    /// Maior erro de posição das juntas, em metros (ou radianos).
    pub fn erro_juntas(&self) -> Real {
        maior((0..self.mec.len()).flat_map(|m| self.linhas(m, &self.q).0))
    }
    /// J1·M⁻¹·J0ᵀ fatorizado.
    fn schur(&self, j1: &[Linha], j0: &[Linha]) -> Option<Lu> {
        let n = j1.len();
        let mut a = Vec::with_capacity(n * n);
        for l1 in j1 {
            a.extend(j0.iter().map(|l0| l1.acopla(&self.w, l0)));
        }
        Lu::nova(a, n, REG)
    }
    fn fatorizar(&mut self) {
        for m in 0..self.mec.len() {
            let l = self.linhas(m, &self.q).1;
            self.mec[m].s = self.schur(&l, &l).unwrap_or_default();
            self.mec[m].linhas = l;
        }
    }
    /// Tira da velocidade a parte que as juntas não deixam existir, na posição já fatorizada.
    fn projetar(&self, u: &mut [Real]) {
        for m in &self.mec {
            let r: Vec<Real> = m.linhas.iter().map(|l| l.vezes(u)).collect();
            for (x, l) in m.s.resolver(&r).iter().zip(&m.linhas) {
                l.aplicar(&self.w, -x, u);
            }
        }
    }

    // ---------- linhas desiguais ----------
    fn desigual(&self, l: Linha, contacto: bool, dono: usize) -> Desigual {
        let resposta = |l: &Linha, i: usize, k: Real| {
            let o = 3 * l.b[i];
            [self.w[o] * l.j[i][0] * k, self.w[o + 1] * l.j[i][1] * k, self.w[o + 2] * l.j[i][2] * k]
        };
        let mut p: Vec<(usize, [Real; 3])> = (0..l.k).map(|i| (l.b[i], resposta(&l, i, 1.))).collect();
        let mut vistos = [usize::MAX; 3];
        for i in 0..l.k {
            let m = self.mec_de[l.b[i]];
            if m == usize::MAX || vistos.contains(&m) {
                continue;
            }
            vistos[i] = m;
            let mec = &self.mec[m];
            let r: Vec<Real> = mec.linhas.iter().map(|x| x.acopla(&self.w, &l)).collect();
            for (y, x) in mec.s.resolver(&r).iter().zip(&mec.linhas) {
                for i in 0..x.k {
                    let d = resposta(x, i, -y);
                    match p.iter_mut().find(|e| e.0 == x.b[i]) {
                        Some(e) => (0..3).for_each(|c| e.1[c] += d[c]),
                        None => p.push((x.b[i], d)),
                    }
                }
            }
        }
        let mut d = 0.;
        for i in 0..l.k {
            if let Some(e) = p.iter().find(|e| e.0 == l.b[i]) {
                d += (0..3).map(|c| l.j[i][c] * e.1[c]).sum::<Real>();
            }
        }
        Desigual { l, p, lo: 0., hi: Real::INFINITY, vies: 0., ms: 1., is: 0., d, imp: 0., base: 0., atrito: None, contacto, dono }
    }
    /// Linhas normal e tangente de um contacto, e a folga.
    fn linhas_contacto(c: &Contacto2, q: &[Real]) -> (Linha, Linha, Real) {
        let (n, g, p) = c.geo(q);
        let mk = |d: P2| {
            let mut l = Linha::default();
            for (b, s) in [(c.a, -1.), (c.b, 1.)] {
                let r = sub(p, [q[3 * b], q[3 * b + 1]]);
                l.mais(b, [s * d[0], s * d[1], s * cz(r, d)]);
            }
            l
        };
        (mk(n), mk([n[1], -n[0]]), g)
    }
    /// Gauss-Seidel projetado sobre as linhas desiguais. As juntas já estão eliminadas na resposta `p`.
    fn varrer(&mut self, r: &mut [Desigual], u: &mut [Real]) {
        if r.is_empty() {
            return;
        }
        let soma = |p: &[(usize, [Real; 3])], x: Real, u: &mut [Real]| {
            for (b, j) in p {
                for c in 0..3 {
                    u[3 * b + c] += j[c] * x;
                }
            }
        };
        for l in r.iter().filter(|l| l.imp != 0.) {
            soma(&l.p, l.imp, u);
        }
        let duro = self.modo == Modo::Preciso;
        let (max, tol) = if duro { (20000, 1e-12) } else { (self.iteracoes, 0.) };
        let escala = 1. + maior(u.iter().copied());
        let mut fim = !duro;
        for it in 0..max {
            let mut erro: Real = 0.;
            for k in 0..r.len() {
                // sentidos alternados convergem melhor nas pilhas
                let i = if it % 2 == 0 { k } else { r.len() - 1 - k };
                if !(r[i].d > 1e-300) {
                    continue;
                }
                let (lo, hi) = match r[i].atrito {
                    Some((n, mu)) => {
                        let f = mu * (r[n].imp + r[n].base).max(0.);
                        (-f, f)
                    }
                    None => (r[i].lo, r[i].hi),
                };
                let l = &mut r[i];
                let v = l.l.vezes(u) + l.vies;
                let novo = (l.imp - l.ms * v / l.d - l.is * (l.imp + l.base)).clamp(lo - l.base, hi - l.base);
                let x = novo - l.imp;
                if x != 0. {
                    l.imp = novo;
                    soma(&l.p, x, u);
                }
                erro = erro.max((x * l.d).abs());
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

    /// Procura pares próximos (varrimento em x) e atualiza `contactos`, guardando os impulsos anteriores.
    fn detetar(&mut self, h: Real) {
        if self.formas.is_empty() {
            self.contactos.clear();
            return;
        }
        let g = (self.gravidade[0].abs() + self.gravidade[1].abs()) * h;
        let mut cx: Vec<([Real; 4], Real, usize)> = self.formas.iter().enumerate().map(|(i, f)| {
            let o = 3 * f.corpo;
            let alcance = f.v.iter().map(|&l| dot(l, l)).fold(0., Real::max).sqrt();
            let v = (self.u[o] * self.u[o] + self.u[o + 1] * self.u[o + 1]).sqrt() + self.u[o + 2].abs() * alcance;
            let margem = 0.01 + 1.5 * (v + g) * h;
            let m = f.raio + margem;
            let mut a = [Real::INFINITY, Real::INFINITY, Real::NEG_INFINITY, Real::NEG_INFINITY];
            for p in f.mundo(&self.q) {
                a = [a[0].min(p[0] - m), a[1].min(p[1] - m), a[2].max(p[0] + m), a[3].max(p[1] + m)];
            }
            (a, margem, i)
        }).collect();
        cx.sort_by(|a, b| a.0[0].total_cmp(&b.0[0]).then(a.2.cmp(&b.2)));
        let parado = |b: usize| self.w[3 * b] == 0. && self.w[3 * b + 2] == 0.;
        let mut novos = vec![];
        for i in 0..cx.len() {
            let (ci, mi, fi) = &cx[i];
            for (cj, mj, fj) in &cx[i + 1..] {
                if cj[0] > ci[2] {
                    break;
                }
                if cj[1] > ci[3] || ci[1] > cj[3] {
                    continue;
                }
                let (x, y) = (*fi.min(fj), *fi.max(fj));
                let (a, b) = (&self.formas[x], &self.formas[y]);
                if a.corpo == b.corpo || a.grupo & b.mascara == 0 || b.grupo & a.mascara == 0 || (parado(a.corpo) && parado(b.corpo)) {
                    continue;
                }
                colidir(&self.formas, x, y, &self.q, mi + mj, &mut novos);
            }
        }
        novos.sort_by_key(|c| c.id);
        let antigos: BTreeMap<_, _> = self.contactos.iter().map(|c| (c.id, (c.d1, c.d2))).collect();
        for c in &mut novos {
            if let Some(&(d1, d2)) = antigos.get(&c.id) {
                c.d1 = d1;
                c.d2 = d2;
            }
        }
        self.contactos = novos;
    }

    /// Soma das forças em `f` e as de cada domínio não conservativo em `ext`.
    fn forcas(&self, q: &[Real], u: &[Real], t: Real, conserv: &[bool], f: &mut [Real], ext: &mut [Real]) {
        f.fill(0.);
        ext.fill(0.);
        let v = self.vista(q, u, t);
        for (d, &c) in self.dominios.iter().zip(conserv) {
            d.forcas(&v, &mut Forcas { dim: 2, f: if c { &mut *f } else { &mut *ext } });
        }
        for i in 0..f.len() {
            f[i] += ext[i];
        }
        for i in self.moveis() {
            f[3 * i] += self.massa[i] * self.gravidade[0];
            f[3 * i + 1] += self.massa[i] * self.gravidade[1];
        }
    }

    /// Guarda os impulsos das linhas em cada dono e soma o trabalho de cada tipo.
    fn guardar(&mut self, r: &[Desigual], fase: usize, ua: &[Real], ub: &[Real]) {
        for l in r {
            let w = l.imp * 0.5 * (l.l.vezes(ua) + l.l.vezes(ub));
            if l.contacto {
                let c = &mut self.contactos[l.dono];
                (if fase == 0 { &mut c.d1 } else { &mut c.d2 })[l.atrito.is_some() as usize] = l.imp;
                self.contas.contacto += w;
            } else {
                self.impulso_atuadores[l.dono][fase] = l.imp;
                self.contas.externo += w;
            }
        }
    }

    /// Um passo de duração `h`. Dá erro se o fecho das juntas não convergir; o estado fica então a meio:
    /// usa `gravar`/`repor`, ou `avancar`, que trata disso.
    pub fn passo(&mut self, h: Real) -> Result<(), String> {
        if !self.preparado {
            self.preparar();
        }
        self.detetar(h);
        let nq = self.q.len();
        let (q0, u0) = (self.q.clone(), self.u.clone());
        let (mut f, mut ext) = (vec![0.; nq], vec![0.; nq]);
        let conserv: Vec<bool> = {
            let v = self.vista(&q0, &u0, self.t);
            self.dominios.iter().map(|d| d.potencial(&v).is_some()).collect()
        };
        let trabalho = |f: &[Real], a: &[Real], b: &[Real]| -> Real { (0..nq).map(|i| f[i] * 0.25 * h * (a[i] + b[i])).sum() };

        // ---------- fase 1: impulsos em q0 ----------
        self.forcas(&q0, &u0, self.t, &conserv, &mut f, &mut ext);
        let mut u: Vec<Real> = (0..nq).map(|i| u0[i] + 0.5 * h * self.w[i] * f[i]).collect();
        self.projetar(&mut u);
        let jogo = self.modo == Modo::Jogo;
        // contacto suave: 30 Hz, amortecimento 10 (constantes do Box2D v3)
        let om = 2. * PI * (0.125 / h).min(30.);
        let a1 = 20. + h * om;
        let a2 = h * om * a1;
        let lei = |g: Real| {
            if g > 0. || !jogo { (g / h, 1., 0.) } else { ((om / a1 * g).max(-3.), a2 / (1. + a2), 1. / (1. + a2)) }
        };
        let mut r: Vec<Desigual> = vec![];
        for i in 0..self.atuadores.len() {
            let a = self.atuadores[i].linha(&q0);
            let mut d = self.desigual(a.l, false, i);
            d.imp = self.impulso_atuadores[i][0];
            if a.batente {
                (d.vies, d.ms, d.is) = lei(a.x);
            } else {
                (d.vies, d.lo, d.hi) = (-a.x, a.min * h / 2., a.max * h / 2.);
                d.imp = d.imp.clamp(d.lo, d.hi);
            }
            r.push(d);
        }
        for i in 0..self.contactos.len() {
            let c = self.contactos[i];
            self.contactos[i].d1 = [0.; 2];
            let (ln, lt, g) = Self::linhas_contacto(&c, &q0);
            if self.formas[c.fa].sensor || self.formas[c.fb].sensor || (self.sem_abertos && g > 1e-9) {
                continue;
            }
            self.est.penetracao_max = self.est.penetracao_max.max(-g);
            let mut d = self.desigual(ln, true, i);
            (d.vies, d.ms, d.is) = lei(g);
            d.imp = c.d1[0];
            let mut t = self.desigual(lt, true, i);
            t.imp = c.d1[1];
            t.atrito = Some((r.len(), c.mu));
            r.push(d);
            r.push(t);
        }
        self.varrer(&mut r, &mut u);

        // Newton: fechar as juntas em q1, com impulsos na direção de J(q0)
        let mut q1: Vec<Real> = (0..nq).map(|i| q0[i] + h * u[i]).collect();
        let mut novos = Vec::with_capacity(self.mec.len());
        for m in 0..self.mec.len() {
            let mut it = 0;
            novos.push(loop {
                let (c, l1) = self.linhas(m, &q1);
                let e = maior(c.iter().copied());
                if e < TOL {
                    break l1;
                }
                it += 1;
                self.est.newton += 1;
                let s = if it > 20 || !e.is_finite() { None } else { self.schur(&l1, &self.mec[m].linhas) };
                let Some(s) = s else {
                    self.est.falhas += 1;
                    return Err(format!("as juntas não fecham em t={:.6} (erro {e:.2e}): passo demasiado grande", self.t));
                };
                for (x, l) in s.resolver(&c).iter().zip(&self.mec[m].linhas) {
                    l.aplicar(&self.w, -x / h, &mut u);
                }
                for l in &self.mec[m].linhas {
                    for b in &l.b[..l.k] {
                        for c in 3 * b..3 * b + 3 {
                            q1[c] = q0[c] + h * u[c];
                        }
                    }
                }
            });
        }
        if q1.iter().any(|x| !x.is_finite()) {
            self.est.falhas += 1;
            return Err(format!("valor infinito em t={:.6}", self.t));
        }
        self.contas.externo += trabalho(&ext, &u0, &u);
        self.guardar(&r, 0, &u0, &u);

        // ---------- posição fechada: os domínios avançam uma vez ----------
        self.q.clone_from(&q1);
        for (m, l) in novos.into_iter().enumerate() {
            self.mec[m].s = self.schur(&l, &l).unwrap_or_default();
            self.mec[m].linhas = l;
        }
        let mut dom = std::mem::take(&mut self.dominios);
        for d in &mut dom {
            d.avancar(&self.vista(&q0, &u0, self.t), &self.vista(&q1, &u, self.t + h), h);
        }
        self.dominios = dom;

        // ---------- fase 2: impulsos em q1 ----------
        let um = u;
        r.clear();
        for i in 0..self.atuadores.len() {
            let a = self.atuadores[i].linha(&q1);
            let [d1, d2] = self.impulso_atuadores[i];
            self.impulso_atuadores[i][1] = 0.;
            if a.batente && d1 <= 0. {
                continue;
            }
            let mut d = self.desigual(a.l, false, i);
            if a.batente {
                d.base = d1;
                d.imp = d2.max(-d1);
            } else {
                (d.vies, d.lo, d.hi) = (-a.x, a.min * h / 2., a.max * h / 2.);
                d.imp = d2.clamp(d.lo, d.hi);
            }
            r.push(d);
        }
        let limiar = if jogo { 1. } else { (2. * dot(self.gravidade, self.gravidade).sqrt() * h).max(1e-9) };
        for i in 0..self.contactos.len() {
            let c = self.contactos[i];
            self.contactos[i].d2 = [0.; 2];
            if c.d1[0] <= 0. {
                continue;
            }
            let (ln, lt, _) = Self::linhas_contacto(&c, &q1);
            let vn0 = Self::linhas_contacto(&c, &q0).0.vezes(&u0);
            let mut d = self.desigual(ln, true, i);
            if vn0 < -limiar {
                d.vies = c.e * vn0;
            }
            d.base = c.d1[0];
            d.imp = c.d2[0].max(-d.base);
            let mut t = self.desigual(lt, true, i);
            t.base = c.d1[1];
            t.imp = c.d2[1];
            t.atrito = Some((r.len(), c.mu));
            r.push(d);
            r.push(t);
        }
        // forças que dependem da velocidade: ponto fixo em u1, para manter a 2.ª ordem
        let voltas = if self.dominios.iter().any(|d| d.depende_da_velocidade()) { 4 } else { 1 };
        let mut u1 = um.clone();
        for _ in 0..voltas {
            self.forcas(&q1, &u1, self.t + h, &conserv, &mut f, &mut ext);
            u1 = (0..nq).map(|i| um[i] + 0.5 * h * self.w[i] * f[i]).collect();
            self.projetar(&mut u1);
            self.varrer(&mut r, &mut u1);
        }
        self.contas.externo += trabalho(&ext, &um, &u1);
        self.guardar(&r, 1, &um, &u1);
        self.u = u1;
        self.t += h;
        self.est.passos += 1;
        let c = &mut self.contas;
        let (ext, con) = (c.externo, c.contacto);
        self.contas.cinetica = self.cinetica();
        self.contas.potencial = self.potencial();
        self.contas.residuo = self.contas.cinetica + self.contas.potencial - self.e0 - ext - con;
        Ok(())
    }

    /// Passo de 4.ª ordem (Yoshida): três passos de 2.ª ordem. Só para sistemas conservativos sem contacto.
    pub fn passo4(&mut self, h: Real) -> Result<(), String> {
        let c = libm::cbrt(2.);
        let w1 = 1. / (2. - c);
        self.passo(w1 * h)?;
        self.passo(-c * w1 * h)?;
        self.passo(w1 * h)
    }

    /// Maior passo que respeita a rotação por passo e os pedidos dos domínios.
    pub fn passo_maximo(&self) -> Real {
        let lim = if self.modo == Modo::Jogo { 0.65 } else { 0.08 };
        let w = (0..self.n()).map(|i| self.u[3 * i + 2].abs()).fold(1e-9, Real::max);
        let v = self.vista(&self.q, &self.u, self.t);
        self.dominios.iter().map(|d| d.passo_maximo(&v)).fold(lim / w, Real::min)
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
    /// Um passo que se divide a meio quando algum solver falha.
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
    /// Divide o passo no instante de cada choque: voo até ~1e-10 m do contacto, depois um choque quase instantâneo.
    fn passo_com_choques(&mut self, h: Real) -> Result<(), String> {
        let mut resta = h;
        for _ in 0..8 {
            let ini = self.gravar();
            self.detetar(resta);
            let abertos: Vec<Contacto2> = self.contactos.iter().filter(|c| c.geo(&self.q).1 > 1e-9).copied().collect();
            self.repor(&ini);
            self.passo(resta)?;
            let bateu = |c: &Contacto2| c.d1[0] > 0. && abertos.iter().any(|a| a.id == c.id);
            if !self.contactos.iter().any(bateu) {
                return Ok(());
            }
            // folga mais pequena, entre os contactos que estavam abertos, depois de voar x segundos sem eles
            let voo = |s: &mut Self, x: Real| -> Result<Real, String> {
                s.repor(&ini);
                if x > 0. {
                    s.sem_abertos = true;
                    let r = s.passo(x);
                    s.sem_abertos = false;
                    r?;
                }
                Ok(abertos.iter().map(|c| c.geo(&s.q).1).fold(Real::INFINITY, Real::min))
            };
            let (mut a, mut b) = (0., resta);
            let (mut ga, mut gb) = (voo(self, 0.)?, voo(self, resta)?);
            if gb > 0. {
                return Ok(()); // afinal passa ao lado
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

    /// Repete a simulação de duração `dur` com passos h, h/2 e h/4. Devolve (erro estimado em q com h/4, ordem observada).
    /// O mundo volta ao instante inicial.
    pub fn medir_erro(&mut self, dur: Real, h: Real) -> Result<(Real, Real), String> {
        if !self.preparado {
            self.preparar();
        }
        let ini = self.gravar();
        let mut fim = vec![];
        for d in [1, 2, 4] {
            self.repor(&ini);
            let n = (dur / h).round() as usize * d;
            for _ in 0..n {
                self.passo(dur / n as Real)?;
            }
            fim.push(self.q.clone());
        }
        self.repor(&ini);
        let dist = |a: &[Real], b: &[Real]| maior(a.iter().zip(b).map(|(x, y)| x - y));
        let (e1, e2) = (dist(&fim[0], &fim[1]), dist(&fim[1], &fim[2]));
        Ok((e2 / 3., libm::log2(e1 / e2)))
    }
}
