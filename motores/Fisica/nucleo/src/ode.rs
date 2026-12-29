//! Integrador adaptativo Dormand-Prince 5(4), com controlo do erro pedido.
use crate::Real;

const C: [Real; 7] = [0., 1. / 5., 3. / 10., 4. / 5., 8. / 9., 1., 1.];
const A: [[Real; 6]; 7] = [
    [0.; 6],
    [1. / 5., 0., 0., 0., 0., 0.],
    [3. / 40., 9. / 40., 0., 0., 0., 0.],
    [44. / 45., -56. / 15., 32. / 9., 0., 0., 0.],
    [19372. / 6561., -25360. / 2187., 64448. / 6561., -212. / 729., 0., 0.],
    [9017. / 3168., -355. / 33., 46732. / 5247., 49. / 176., -5103. / 18656., 0.],
    [35. / 384., 0., 500. / 1113., 125. / 192., -2187. / 6784., 11. / 84.],
];
const E: [Real; 7] = [71. / 57600., 0., -71. / 16695., 71. / 1920., -17253. / 339200., 22. / 525., -1. / 40.];

pub struct ResumoOde {
    pub passos: usize,
    pub rejeitados: usize,
}

/// Integra `y' = f(t, y)` de `t0` a `t1`. Devolve erro se o passo ficar minúsculo (singularidade) ou houver NaN.
pub fn dp5(
    mut f: impl FnMut(Real, &[Real], &mut [Real]),
    t0: Real,
    t1: Real,
    y: &mut [Real],
    rtol: Real,
    atol: Real,
) -> Result<ResumoOde, String> {
    let n = y.len();
    let mut k = vec![vec![0.; n]; 7];
    let (mut t, dir) = (t0, (t1 - t0).signum());
    let mut h = (t1 - t0) * 1e-3;
    let mut r = ResumoOde { passos: 0, rejeitados: 0 };
    let mut tmp = vec![0.; n];
    f(t, y, &mut k[0]);
    while (t1 - t) * dir > 0. {
        let ultimo = (t + h - t1) * dir >= 0.;
        if ultimo {
            h = t1 - t;
        }
        for s in 1..7 {
            for i in 0..n {
                tmp[i] = y[i] + h * (0..s).map(|j| A[s][j] * k[j][i]).sum::<Real>();
            }
            let (_, resto) = k.split_at_mut(s);
            f(t + C[s] * h, &tmp, &mut resto[0]);
        }
        // tmp já é a solução de 5.ª ordem (a última linha de A é o vetor b)
        let mut e = 0.;
        for i in 0..n {
            let d = h * (0..7).map(|j| E[j] * k[j][i]).sum::<Real>();
            let esc = atol + rtol * y[i].abs().max(tmp[i].abs());
            e += (d / esc) * (d / esc);
        }
        let e = (e / n as Real).sqrt();
        if e <= 1. {
            t = if ultimo { t1 } else { t + h };
            y.copy_from_slice(&tmp);
            k.swap(0, 6);
            r.passos += 1;
        } else {
            r.rejeitados += 1;
        }
        let fator = if e.is_nan() { 0.1 } else { (0.9 * crate::mat::pot(e.max(1e-10), -0.2)).clamp(0.2, 5.) };
        h *= fator;
        if h.abs() < 1e-14 * t.abs().max((t1 - t0).abs()) && (t1 - t) * dir > 0. && !ultimo {
            return Err(format!("passo demasiado pequeno em t={t}: singularidade ou força descontínua"));
        }
    }
    Ok(r)
}
