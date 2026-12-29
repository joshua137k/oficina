// BVH com SAH em 16 caixas por eixo. Nós em pré-ordem: o filho esquerdo é o seguinte.
use crate::mat::*;

struct Cx { min: V3, max: V3 }
impl Cx {
    fn vazia() -> Cx { Cx { min: [f32::MAX; 3], max: [f32::MIN; 3] } }
    fn juntar(&mut self, a: V3, b: V3) { self.min = minimo(self.min, a); self.max = maximo(self.max, b); }
    fn area(&self) -> f32 {
        let d = menos(self.max, self.min);
        if d[0] < 0.0 { 0.0 } else { d[0] * d[1] + d[1] * d[2] + d[2] * d[0] }
    }
}

/// Devolve os nós (2 vec4 cada) e a nova ordem dos triângulos.
pub fn construir(min: &[V3], max: &[V3]) -> (Vec<[f32; 4]>, Vec<usize>) {
    let mut ordem: Vec<usize> = (0..min.len()).collect();
    let mut nos = Vec::new();
    if !ordem.is_empty() {
        let n = ordem.len();
        dividir(min, max, &mut ordem, 0, n, &mut nos, 0);
    }
    (nos, ordem)
}

fn dividir(min: &[V3], max: &[V3], ordem: &mut [usize], inicio: usize, fim: usize, nos: &mut Vec<[f32; 4]>, fundo: u32) {
    let mut tudo = Cx::vazia();
    let mut centros = Cx::vazia();
    for &i in &ordem[inicio..fim] {
        tudo.juntar(min[i], max[i]);
        let c = por(mais(min[i], max[i]), 0.5);
        centros.juntar(c, c);
    }
    let eu = nos.len() / 2;
    nos.push([tudo.min[0], tudo.min[1], tudo.min[2], 0.0]);
    nos.push([tudo.max[0], tudo.max[1], tudo.max[2], 0.0]);
    let n = fim - inicio;
    let folha = |nos: &mut Vec<[f32; 4]>| {
        nos[eu * 2][3] = f32::from_bits(inicio as u32);
        nos[eu * 2 + 1][3] = f32::from_bits(n as u32);
    };
    if n <= 4 || fundo >= 60 {
        return folha(nos);
    }
    const B: usize = 16;
    let mut melhor: Option<(usize, usize, f32)> = None;
    let caixa_de = |i: usize, eixo: usize, ext: f32| {
        let c = (min[i][eixo] + max[i][eixo]) * 0.5;
        (((c - centros.min[eixo]) / ext * B as f32) as usize).min(B - 1)
    };
    for eixo in 0..3 {
        let ext = centros.max[eixo] - centros.min[eixo];
        if ext < 1e-9 {
            continue;
        }
        let mut cx: Vec<Cx> = (0..B).map(|_| Cx::vazia()).collect();
        let mut q = [0usize; B];
        for &i in &ordem[inicio..fim] {
            let b = caixa_de(i, eixo, ext);
            cx[b].juntar(min[i], max[i]);
            q[b] += 1;
        }
        let mut direita = [0.0f32; B];
        let mut ac = Cx::vazia();
        let mut na = 0;
        for b in (1..B).rev() {
            ac.juntar(cx[b].min, cx[b].max);
            na += q[b];
            direita[b] = ac.area() * na as f32;
        }
        let mut ac = Cx::vazia();
        let mut na = 0;
        for b in 0..B - 1 {
            ac.juntar(cx[b].min, cx[b].max);
            na += q[b];
            if na == 0 || na == n {
                continue;
            }
            let custo = ac.area() * na as f32 + direita[b + 1];
            if melhor.map_or(true, |m| custo < m.2) {
                melhor = Some((eixo, b, custo));
            }
        }
    }
    let meio = match melhor {
        Some((eixo, corte, custo)) => {
            if n <= 8 && custo >= tudo.area() * n as f32 {
                return folha(nos);
            }
            let ext = centros.max[eixo] - centros.min[eixo];
            let mut m = inicio;
            for k in inicio..fim {
                if caixa_de(ordem[k], eixo, ext) <= corte {
                    ordem.swap(k, m);
                    m += 1;
                }
            }
            m
        }
        None => inicio + n / 2,
    };
    dividir(min, max, ordem, inicio, meio, nos, fundo + 1);
    let direito = nos.len() / 2;
    nos[eu * 2][3] = f32::from_bits(direito as u32);
    dividir(min, max, ordem, meio, fim, nos, fundo + 1);
}
