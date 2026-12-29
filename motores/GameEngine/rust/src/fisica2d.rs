use rapier2d::control::{CharacterCollision, KinematicCharacterController};
use rapier2d::prelude::*;
use std::f32::consts::{PI, TAU};
use wasm_bindgen::prelude::*;

/// Floats por corpo na saída: x, y, ângulo, 0.
const PASSO: usize = 4;

/// Mundo de física 2D. Os corpos são identificados por um número (id).
#[wasm_bindgen]
pub struct Mundo2D {
    mundo: PhysicsWorld,
    corpos: Vec<Option<(RigidBodyHandle, ColliderHandle)>>,
    livres: Vec<u32>,
    antes: Vec<[f32; 3]>,
    agora: Vec<[f32; 3]>,
    saida: Vec<f32>,
    pares: Vec<(u32, u32, u32)>,
    toques_personagem: Vec<(u32, u32, u32)>,
    eventos: Vec<u32>,
    controlador: KinematicCharacterController,
}

#[wasm_bindgen]
impl Mundo2D {
    #[wasm_bindgen(constructor)]
    pub fn new(gx: f32, gy: f32) -> Mundo2D {
        let mut mundo = PhysicsWorld::new();
        mundo.gravity = Vector::new(gx, gy);
        Mundo2D {
            mundo,
            corpos: Vec::new(),
            livres: Vec::new(),
            antes: Vec::new(),
            agora: Vec::new(),
            saida: Vec::new(),
            pares: Vec::new(),
            toques_personagem: Vec::new(),
            eventos: Vec::new(),
            controlador: KinematicCharacterController::default(),
        }
    }

    /// p = [tipo, forma, x, y, ângulo, a, b, densidade, atrito, ressalto, sensor, travarRotação, ccd]
    /// tipo: 0 fixo, 1 dinâmico, 2 cinemático. forma: 0 caixa (a,b = meias medidas), 1 bola (a = raio),
    /// 2 cápsula (a = raio, b = meia altura do cilindro).
    pub fn criar(&mut self, p: &[f32]) -> u32 {
        let id = self.livres.pop().unwrap_or(self.corpos.len() as u32);
        let corpo = match p[0] as u32 {
            0 => RigidBodyBuilder::fixed(),
            // um cinemático parado não pode adormecer: depois deixava de obedecer a novas posições
            2 => RigidBodyBuilder::kinematic_position_based().can_sleep(false),
            _ => RigidBodyBuilder::dynamic(),
        }
        .translation(Vector::new(p[2], p[3]))
        .rotation(p[4])
        .ccd_enabled(p[12] > 0.0);
        let corpo = if p[11] > 0.0 { corpo.lock_rotations() } else { corpo };
        let sensor = p[10] > 0.0;
        let forma = match p[1] as u32 {
            1 => ColliderBuilder::ball(p[5]),
            2 => ColliderBuilder::capsule_y(p[6], p[5]),
            _ => ColliderBuilder::cuboid(p[5], p[6]),
        }
        .density(p[7])
        .friction(p[8])
        .restitution(p[9])
        .sensor(sensor)
        .active_collision_types(if sensor { ActiveCollisionTypes::all() } else { ActiveCollisionTypes::default() })
        .user_data(id as u128);
        let par = self.mundo.insert(corpo, forma);
        let estado = [p[2], p[3], p[4]];
        let i = id as usize;
        if i == self.corpos.len() {
            self.corpos.push(Some(par));
            self.antes.push(estado);
            self.agora.push(estado);
            self.saida.resize(self.corpos.len() * PASSO, 0.0);
        } else {
            self.corpos[i] = Some(par);
            self.antes[i] = estado;
            self.agora[i] = estado;
        }
        self.escrever(i, estado);
        id
    }

    pub fn remover(&mut self, id: u32) {
        if let Some((h, _)) = self.corpos.get_mut(id as usize).and_then(Option::take) {
            self.mundo.remove_body(h);
            self.livres.push(id);
            self.pares.retain(|p| p.0 != id && p.1 != id);
        }
    }

    pub fn passo(&mut self, dt: f32) {
        self.mundo.integration_parameters.dt = dt;
        self.mundo.step();
        for (i, c) in self.corpos.iter().enumerate() {
            let Some((h, _)) = c else { continue };
            let b = &self.mundo.bodies[*h];
            let t = b.translation();
            self.antes[i] = self.agora[i];
            self.agora[i] = [t.x, t.y, b.rotation().angle()];
        }
        self.recolher_eventos();
    }

    /// Escreve na saída as posições entre o penúltimo e o último passo (alfa 0..1).
    pub fn interpolar(&mut self, alfa: f32) {
        for i in 0..self.corpos.len() {
            let (p, q) = (self.antes[i], self.agora[i]);
            let mut da = q[2] - p[2];
            if da > PI {
                da -= TAU;
            } else if da < -PI {
                da += TAU;
            }
            self.escrever(i, [p[0] + (q[0] - p[0]) * alfa, p[1] + (q[1] - p[1]) * alfa, p[2] + da * alfa]);
        }
    }

    pub fn ponteiro(&self) -> *const f32 {
        self.saida.as_ptr()
    }

    pub fn comprimento(&self) -> usize {
        self.saida.len()
    }

    /// [x, y, ângulo, vx, vy, velocidade angular]
    pub fn estado(&self, id: u32) -> Vec<f32> {
        match self.corpo(id) {
            Some(h) => {
                let b = &self.mundo.bodies[h];
                let (t, v) = (b.translation(), b.linvel());
                vec![t.x, t.y, b.rotation().angle(), v.x, v.y, b.angvel()]
            }
            None => Vec::new(),
        }
    }

    pub fn velocidade(&mut self, id: u32, vx: f32, vy: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_linvel(Vector::new(vx, vy), true);
        }
    }

    pub fn impulso(&mut self, id: u32, x: f32, y: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_impulse(Vector::new(x, y), true);
        }
    }

    /// Teletransporta (sem interpolação).
    pub fn posicao(&mut self, id: u32, x: f32, y: f32, angulo: f32) {
        if let Some(h) = self.corpo(id) {
            let b = &mut self.mundo.bodies[h];
            b.set_translation(Vector::new(x, y), true);
            b.set_rotation(Rotation::new(angulo), true);
            b.set_next_kinematic_translation(Vector::new(x, y));
            self.antes[id as usize] = [x, y, angulo];
            self.agora[id as usize] = [x, y, angulo];
        }
    }

    /// Corpo cinemático (plataforma móvel): vai para este ponto no próximo passo.
    pub fn mover_para(&mut self, id: u32, x: f32, y: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_next_kinematic_translation(Vector::new(x, y));
        }
    }

    /// Move um personagem cinemático sem atravessar nada. Devolve 1 se está no chão, +2 se escorrega.
    pub fn mover_personagem(&mut self, id: u32, dx: f32, dy: f32, dt: f32) -> u32 {
        let Some(&Some((h, ch))) = self.corpos.get(id as usize) else { return 0 };
        let forma = self.mundo.colliders[ch].shared_shape().clone();
        let pos = *self.mundo.colliders[ch].position();
        let filtro = QueryFilter::default().exclude_rigid_body(h).exclude_sensors();
        let mut batidas: Vec<CharacterCollision> = Vec::new();
        let mov = self.controlador.move_shape(
            dt,
            &self.mundo.query_pipeline_with_filter(filtro),
            &*forma,
            &pos,
            Vector::new(dx, dy),
            |c| batidas.push(c),
        );
        for c in &batidas {
            if let Some(outro) = self.mundo.colliders.get(c.handle) {
                let o = outro.user_data as u32;
                self.toques_personagem.push((id.min(o), id.max(o), 0));
            }
        }
        if !batidas.is_empty() {
            // empurra os corpos dinâmicos em que bateu
            let massa = 1.0;
            let mut consultas = self.mundo.broad_phase.as_query_pipeline_mut(
                self.mundo.narrow_phase.query_dispatcher(),
                &mut self.mundo.bodies,
                &mut self.mundo.colliders,
                filtro,
            );
            self.controlador.solve_character_collision_impulses(dt, &mut consultas, &*forma, massa, batidas.iter());
        }
        let alvo = self.mundo.bodies[h].translation() + mov.translation;
        self.mundo.bodies[h].set_next_kinematic_translation(alvo);
        (mov.grounded as u32) | ((mov.is_sliding_down_slope as u32) << 1)
    }

    /// [id, distância, normal x, normal y] do primeiro corpo atingido, ou vazio.
    pub fn raio(&self, ox: f32, oy: f32, dx: f32, dy: f32, max: f32, ignorar: i32) -> Vec<f32> {
        let mut filtro = QueryFilter::default().exclude_sensors();
        if ignorar >= 0 {
            if let Some(h) = self.corpo(ignorar as u32) {
                filtro = filtro.exclude_rigid_body(h);
            }
        }
        let raio = Ray::new(Vector::new(ox, oy), Vector::new(dx, dy));
        match self.mundo.cast_ray_and_get_normal(&raio, max, true, filtro) {
            Some((c, r)) => vec![self.mundo.colliders[c].user_data as f32, r.time_of_impact, r.normal.x, r.normal.y],
            None => Vec::new(),
        }
    }

    /// Eventos desde a última leitura: grupos [começou(1)/acabou(0), a, b, sensor].
    pub fn eventos(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.eventos)
    }
}

impl Mundo2D {
    fn corpo(&self, id: u32) -> Option<RigidBodyHandle> {
        self.corpos.get(id as usize).copied().flatten().map(|c| c.0)
    }

    fn escrever(&mut self, i: usize, e: [f32; 3]) {
        self.saida[i * PASSO..i * PASSO + 3].copy_from_slice(&e);
    }

    fn recolher_eventos(&mut self) {
        let id = |h: ColliderHandle| self.mundo.colliders.get(h).map(|c| c.user_data as u32);
        let mut novos: Vec<(u32, u32, u32)> = std::mem::take(&mut self.toques_personagem);
        for p in self.mundo.contact_pairs() {
            if p.has_any_active_contact() {
                if let (Some(a), Some(b)) = (id(p.collider1), id(p.collider2)) {
                    novos.push((a.min(b), a.max(b), 0));
                }
            }
        }
        for (h1, _, h2, _, toca) in self.mundo.intersection_pairs() {
            if toca {
                if let (Some(a), Some(b)) = (id(h1), id(h2)) {
                    novos.push((a.min(b), a.max(b), 1));
                }
            }
        }
        novos.sort_unstable();
        novos.dedup();
        for n in &novos {
            if self.pares.binary_search(n).is_err() {
                self.eventos.extend_from_slice(&[1, n.0, n.1, n.2]);
            }
        }
        for v in &self.pares {
            if novos.binary_search(v).is_err() {
                self.eventos.extend_from_slice(&[0, v.0, v.1, v.2]);
            }
        }
        self.pares = novos;
        // se ninguém ler os eventos, não crescem sem limite
        if self.eventos.len() > 4096 {
            self.eventos.drain(..self.eventos.len() - 4096);
        }
    }
}
