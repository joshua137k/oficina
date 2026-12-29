//! O mesmo motor de 4 cilindros com os corpos em 3D: cada cilindro no seu sítio ao longo da cambota.
//! Aparecem os momentos que o plano não mostra (o bloco a baloiçar de uma ponta à outra).
use crate::campos::{Mola, Molas};
use crate::d3::*;
use crate::mat::*;
use crate::motor::*;
use crate::{Modo, Real, FIXO};

/// Distância entre cilindros e posição de cada um ao longo da cambota (eixo z).
pub const PASSO_CIL: Real = 0.1;
pub fn z_cil(i: usize) -> Real { (i as Real - 1.5) * PASSO_CIL }

pub struct Motor43 {
    pub m: Mundo3,
    pub cfg: Config,
    pub cambota: usize,
    pub biela: [usize; 4],
    pub pistao: [usize; 4],
    pub bloco: usize,
    eixo: Eixo,
    a: [usize; 3],
    pub arranque: bool,
    pub sem_atrito: bool,
    pub carga: Real,
    pub binario: Real,
    /// Binário do gás nos pistões, média do ciclo.
    pub binario_indicado: Real,
    acum: [Real; 3],
}
impl Motor43 {
    pub fn novo(modo: Modo, rpm: Real, apoios: bool) -> Motor43 {
        let cfg = Config::default();
        let w = rpm * PI / 30.;
        let mut m = Mundo3::novo(modo);
        m.gravidade = V3::ZERO;
        let bloco = if apoios { m.corpo(120., M3::diag(4., 5., 4.), V3::ZERO, Quat::ID, V3::ZERO, V3::ZERO) } else { FIXO };
        let cambota = m.corpo(16., M3::diag(0.35, 0.35, I_CAMBOTA), V3::ZERO, Quat::ID, V3::ZERO, v3(0., 0., w));
        let e = m.revoluta(cambota, bloco, V3::ZERO, V3::Z);
        let mut biela = [0; 4];
        let mut pistao = [0; 4];
        for i in 0..4 {
            let z = v3(0., 0., z_cil(i));
            let wb = -LADO[i] * cfg.r * w / cfg.l;
            let moente = v3(0., LADO[i] * cfg.r, 0.) + z;
            biela[i] = m.corpo(0.55, M3::diag(0.0022, 2e-4, 0.0022), moente + v3(0., cfg.lb, 0.), Quat::ID, v3(wb * (cfg.l - cfg.lb), 0., 0.), v3(0., 0., wb));
            let topo = v3(0., altura(&cfg, 0., i), 0.) + z;
            pistao[i] = m.corpo(0.4, M3::diag(4e-4, 5e-4, 4e-4), topo, Quat::ID, V3::ZERO, V3::ZERO);
            m.prismatica(pistao[i], bloco, topo, V3::Y);
            m.rotula(biela[i], cambota, moente);
            // cavilha do pistão: junta a ponta da biela em x e y e mantém-na no plano; z já está preso no moente
            for n in [V3::X, V3::Y] {
                m.junta(Junta3::Plano { a: biela[i], ra: v3(0., cfg.l - cfg.lb, 0.), b: pistao[i], rb: V3::ZERO, n });
                m.perp(biela[i], V3::Z, pistao[i], n);
            }
        }
        let a = [0, 1, 2].map(|k| m.atuador(Atuador3::Rotacao { e, vel: if k == 1 { 26. } else { 0. }, min: 0., max: 0. }));
        if apoios {
            // quatro apoios de borracha nos cantos; em 3D cada um segura nas três direções
            let k = 140. * (2. * PI * 10.) * (2. * PI * 10.) / 4.;
            let c = 0.3 * k / (2. * PI * 10.);
            let mut v = vec![];
            for (x, z) in [(-0.25, -0.2), (0.25, -0.2), (-0.25, 0.2), (0.25, 0.2)] {
                let ra = v3(x, 0., z);
                v.push(Mola { a: bloco, ra, b: FIXO, rb: ra, repouso: 0., k, c });
            }
            m.dominios.push(Box::new(Molas(v)));
        }
        m.dominios.push(Box::new(Gas::novo(cfg.clone(), cambota, bloco, pistao, 0.)));
        let (ep, ev) = m.preparar();
        debug_assert!(ep < 1e-9 && ev < 1e-6, "montagem incoerente: {ep:.1e} m, {ev:.1e} m/s");
        Motor43 { m, cfg, cambota, biela, pistao, bloco, eixo: e, a, arranque: false, sem_atrito: false, carga: 0., binario: 0., binario_indicado: 0., acum: [0.; 3] }
    }
    pub fn gas(&mut self) -> &mut Gas { self.m.dominio::<Gas>().unwrap() }
    pub fn gas_ref(&self) -> &Gas { self.m.dominios.iter().find_map(|d| d.any_ref().downcast_ref()).unwrap() }
    pub fn omega(&self) -> Real {
        let w = |b: usize| if b == FIXO { V3::ZERO } else { self.m.quat(b).mat().v(self.m.omega(b)) };
        let e = if self.bloco == FIXO { V3::Z } else { self.m.quat(self.bloco).mat().v(self.eixo.e) };
        (w(self.cambota) - w(self.bloco)).dot(e)
    }
    pub fn rpm(&self) -> Real { self.omega() * 30. / PI }
    pub fn angulo(&self) -> Real { self.gas_ref().angulo_acumulado() }
    pub fn passo(&mut self, h: Real) -> Result<(), String> {
        let atrito = if self.sem_atrito { 0. } else { self.gas_ref().binario_atrito(self.omega()) };
        // a carga nunca faz o motor andar para trás: é um travão
        for (k, (lo, hi)) in [(-atrito, atrito), (0., if self.arranque && self.omega() < 26. { 160. } else { 0. }), (-self.carga, self.carga)].into_iter().enumerate() {
            if let Atuador3::Rotacao { min, max, .. } = &mut self.m.atuadores[self.a[k]] {
                (*min, *max) = (lo, hi);
            }
        }
        let (th0, w0) = (self.angulo(), self.gas_ref().y[CONT + 2]);
        self.m.passo(h)?;
        let [a, b] = self.m.impulso_atuadores[self.a[2]];
        let d = self.angulo() - th0;
        self.acum[0] += d;
        self.acum[1] -= (a + b) / h * d;
        self.acum[2] += self.gas_ref().y[CONT + 2] - w0;
        if self.acum[0] >= 4. * PI {
            self.binario = self.acum[1] / self.acum[0];
            self.binario_indicado = self.acum[2] / self.acum[0];
            self.acum = [0.; 3];
        }
        Ok(())
    }
    pub fn avancar(&mut self, dt: Real, passo: Real) -> Result<(), String> {
        let n = (dt * self.omega().abs().max(60.) * 1.1 / passo).ceil().max(1.) as usize;
        for _ in 0..n {
            self.passo(dt / n as Real)?;
        }
        Ok(())
    }
}
