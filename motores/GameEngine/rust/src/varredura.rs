//! A varredura do personagem: até onde uma forma anda antes de bater noutra.
//! A do parry (o cast do GJK) falha com chãos grandes: não vê o chão, ou dá uma parede que não existe, e o
//! personagem afundava-se. Aqui avança-se pela distância entre as duas formas, que nunca passa do toque.

use rapier3d::parry::query::details::{self, NormalConstraints, ShapeCastOptions};
use rapier3d::parry::query::{
    ClosestPoints, Contact, ContactManifold, ContactManifoldsWorkspace, DefaultQueryDispatcher, NonlinearRigidMotion,
    PersistentQueryDispatcher, QueryDispatcher, ShapeCastHit, ShapeCastStatus, ShapeDistance, ShapeIntersection,
    Unsupported,
};
use rapier3d::parry::shape::{Cuboid, Shape};
use rapier3d::prelude::*;

/// O do parry, menos a varredura entre formas convexas.
pub struct Varredura;

/// A esta distância (m) do alvo, conta como tocar.
const FOLGA_DO_TOQUE: f32 = 1.0e-4;
/// Num toque de raspão os passos encolhem: ao fim destes, fica onde está.
const PASSOS: u32 = 32;
/// Uma caixa com meias medidas maiores do que isto é recortada à volta da outra forma.
const CAIXA_GRANDE: f32 = 4.0;

/// Avança a forma 2 até tocar na 1. `velocidade` é a da forma 2, vista da 1.
fn avancar(
    posicao: &Pose,
    velocidade: Vector,
    forma1: &dyn Shape,
    forma2: &dyn Shape,
    opcoes: ShapeCastOptions,
) -> Result<Option<ShapeCastHit>, Unsupported> {
    let mut tempo = 0.0;
    for passo in 0..PASSOS {
        let mut agora = *posicao;
        agora.translation += velocidade * tempo;
        let Some(toque) = contacto(&agora, forma1, forma2)? else {
            return Ok(None);
        };
        let falta = toque.dist - opcoes.target_distance;
        let aproxima = -toque.normal1.dot(velocidade);
        let chegou = falta <= FOLGA_DO_TOQUE;
        // já encostado e a afastar-se, ou ainda longe e a não chegar mais perto
        let ja_encostado = passo == 0 && chegou && !opcoes.stop_at_penetration;
        if (ja_encostado && aproxima <= 0.0) || (!chegou && aproxima <= 1.0e-6) {
            return Ok(None);
        }
        if chegou || passo == PASSOS - 1 {
            let dentro = passo == 0 && toque.dist < opcoes.target_distance;
            return Ok(Some(ShapeCastHit {
                time_of_impact: tempo,
                normal1: toque.normal1,
                normal2: toque.normal2,
                witness1: toque.point1,
                witness2: toque.point2,
                status: if dentro { ShapeCastStatus::PenetratingOrWithinTargetDist } else { ShapeCastStatus::Converged },
                subshape1: 0,
                subshape2: 0,
            }));
        }
        tempo += falta / aproxima;
        if tempo > opcoes.max_time_of_impact {
            break;
        }
    }
    Ok(None)
}

/// Só a parte de uma caixa grande que está perto da outra forma: (a caixa pequena, o centro dela). Com a caixa
/// inteira, a distância a um chão de 200 m erra alguns centímetros. As margens são diferentes dos dois lados
/// para a outra forma nunca ficar no meio exato.
fn recortar(caixa: &Cuboid, outra: &dyn Shape, onde_esta: &Pose) -> Option<(Cuboid, Vector)> {
    let meias = caixa.half_extents;
    if meias.max_element() <= CAIXA_GRANDE {
        return None;
    }
    let perto = outra.compute_aabb(onde_esta);
    let fatia = Vector::splat(0.5).min(meias);
    let de = (perto.mins - Vector::splat(0.61)).clamp(-meias, meias - fatia);
    let ate = (perto.maxs + Vector::splat(0.83)).clamp(-meias + fatia, meias);
    Some((Cuboid::new((ate - de) * 0.5), (ate + de) * 0.5))
}

/// A distância e a normal entre as duas formas. Numa cápsula faz-se a conta ao eixo e tira-se o raio: com a
/// forma redonda o parry só aproxima, e o personagem descia quase 1 cm de repente.
fn contacto(posicao: &Pose, forma1: &dyn Shape, forma2: &dyn Shape) -> Result<Option<Contact>, Unsupported> {
    if let Some(capsula) = forma2.as_capsule() {
        if let Some(mut toque) = contacto_de_caixas(posicao, forma1, &capsula.segment)?.filter(|t| t.dist > 0.0) {
            toque.dist -= capsula.radius;
            toque.point2 += toque.normal2 * capsula.radius;
            return Ok(Some(toque));
        }
    }
    if let Some(capsula) = forma1.as_capsule() {
        if let Some(mut toque) = contacto_de_caixas(posicao, &capsula.segment, forma2)?.filter(|t| t.dist > 0.0) {
            toque.dist -= capsula.radius;
            toque.point1 += toque.normal1 * capsula.radius;
            return Ok(Some(toque));
        }
    }
    // o eixo já está dentro da outra forma, ou não é uma cápsula
    contacto_de_caixas(posicao, forma1, forma2)
}

/// O contacto do parry, com as caixas grandes recortadas.
fn contacto_de_caixas(posicao: &Pose, forma1: &dyn Shape, forma2: &dyn Shape) -> Result<Option<Contact>, Unsupported> {
    let parry = DefaultQueryDispatcher;
    if let Some((menor, centro)) = forma1.as_cuboid().and_then(|caixa| recortar(caixa, forma2, posicao)) {
        let mut mudada = *posicao;
        mudada.translation -= centro;
        let toque = parry.contact(&mudada, &menor, forma2, f32::MAX)?;
        return Ok(toque.map(|mut t| {
            t.point1 += centro;
            t
        }));
    }
    let ao_contrario = posicao.inverse();
    if let Some((menor, centro)) = forma2.as_cuboid().and_then(|caixa| recortar(caixa, forma1, &ao_contrario)) {
        let mudada = *posicao * Pose::from_translation(centro);
        let toque = parry.contact(&mudada, forma1, &menor, f32::MAX)?;
        return Ok(toque.map(|mut t| {
            t.point2 += centro;
            t
        }));
    }
    parry.contact(posicao, forma1, forma2, f32::MAX)
}

impl QueryDispatcher for Varredura {
    fn cast_shapes(
        &self,
        posicao: &Pose,
        velocidade: Vector,
        forma1: &dyn Shape,
        forma2: &dyn Shape,
        opcoes: ShapeCastOptions,
    ) -> Result<Option<ShapeCastHit>, Unsupported> {
        if forma1.as_support_map().is_some() && forma2.as_support_map().is_some() {
            return avancar(posicao, velocidade, forma1, forma2, opcoes);
        }
        // as malhas e os terrenos voltam aqui com cada triângulo
        if let Some(composta) = forma1.as_composite_shape() {
            Ok(details::cast_shapes_composite_shape_shape(self, posicao, velocidade, composta, forma2, opcoes))
        } else if let Some(composta) = forma2.as_composite_shape() {
            Ok(details::cast_shapes_shape_composite_shape(self, posicao, velocidade, forma1, composta, opcoes))
        } else if let Some(terreno) = forma1.as_heightfield() {
            details::cast_shapes_heightfield_shape(self, posicao, velocidade, terreno, forma2, opcoes)
        } else if let Some(terreno) = forma2.as_heightfield() {
            details::cast_shapes_shape_heightfield(self, posicao, velocidade, forma1, terreno, opcoes)
        } else {
            DefaultQueryDispatcher.cast_shapes(posicao, velocidade, forma1, forma2, opcoes)
        }
    }

    // daqui para baixo é o do parry, sem mudar nada

    fn intersection_test(&self, p: &Pose, a: &dyn Shape, b: &dyn Shape) -> Result<ShapeIntersection, Unsupported> {
        DefaultQueryDispatcher.intersection_test(p, a, b)
    }

    fn distance(&self, p: &Pose, a: &dyn Shape, b: &dyn Shape) -> Result<ShapeDistance, Unsupported> {
        DefaultQueryDispatcher.distance(p, a, b)
    }

    fn contact(&self, p: &Pose, a: &dyn Shape, b: &dyn Shape, ate: f32) -> Result<Option<Contact>, Unsupported> {
        DefaultQueryDispatcher.contact(p, a, b, ate)
    }

    fn closest_points(&self, p: &Pose, a: &dyn Shape, b: &dyn Shape, ate: f32) -> Result<ClosestPoints, Unsupported> {
        DefaultQueryDispatcher.closest_points(p, a, b, ate)
    }

    fn cast_shapes_nonlinear(
        &self,
        movimento1: &NonlinearRigidMotion,
        forma1: &dyn Shape,
        movimento2: &NonlinearRigidMotion,
        forma2: &dyn Shape,
        de: f32,
        ate: f32,
        para_ao_entrar: bool,
    ) -> Result<Option<ShapeCastHit>, Unsupported> {
        DefaultQueryDispatcher.cast_shapes_nonlinear(movimento1, forma1, movimento2, forma2, de, ate, para_ao_entrar)
    }
}

impl PersistentQueryDispatcher<ContactManifoldData, ContactData> for Varredura {
    fn contact_manifolds(
        &self,
        p: &Pose,
        a: &dyn Shape,
        b: &dyn Shape,
        ate: f32,
        toques: &mut Vec<ContactManifold<ContactManifoldData, ContactData>>,
        memoria: &mut Option<ContactManifoldsWorkspace>,
    ) -> Result<(), Unsupported> {
        DefaultQueryDispatcher.contact_manifolds(p, a, b, ate, toques, memoria)
    }

    fn contact_manifold_convex_convex(
        &self,
        p: &Pose,
        a: &dyn Shape,
        b: &dyn Shape,
        normais_a: Option<&dyn NormalConstraints>,
        normais_b: Option<&dyn NormalConstraints>,
        ate: f32,
        toque: &mut ContactManifold<ContactManifoldData, ContactData>,
    ) -> Result<(), Unsupported> {
        DefaultQueryDispatcher.contact_manifold_convex_convex(p, a, b, normais_a, normais_b, ate, toque)
    }
}
