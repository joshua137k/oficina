use rapier2d::control::{CharacterCollision, KinematicCharacterController};
use rapier2d::parry::query::details::ShapeCastOptions;
use rapier2d::parry::query::{DefaultQueryDispatcher, QueryDispatcher};
use rapier2d::prelude::*;
use std::f32::consts::{PI, TAU};
use wasm_bindgen::prelude::*;

/// Floats por corpo na saída: x, y, ângulo, 0.
const PASSO: usize = 4;

/// Uma junta 2D do jogo. `eixo`: onde o motor e os limites atuam (None: sem eixo motorizado).
struct Junta2D {
    tipo: u32,
    h: ImpulseJointHandle,
    corpos: [Option<RigidBodyHandle>; 2],
    eixo: Option<JointAxis>,
    mao: Option<RigidBodyHandle>,
}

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
    juntas: Vec<Option<Junta2D>>,
    chao: Option<RigidBodyHandle>,
    empurrados: Vec<RigidBodyHandle>,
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
            juntas: Vec::new(),
            chao: None,
            empurrados: Vec::new(),
        }
    }

    /// Muda a gravidade do mundo 2D em tempo real (ex.: [0, 0] para espaço, [0, 15] para invertida).
    pub fn gravidade(&mut self, gx: f32, gy: f32) {
        self.mundo.gravity = Vector::new(gx, gy);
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
            for j in 0..self.juntas.len() as u32 {
                if self.junta(j).is_some_and(|x| x.corpos.contains(&Some(h))) {
                    self.remover_junta(j);
                }
            }
            self.mundo.remove_body(h);
            self.livres.push(id);
            self.pares.retain(|p| p.0 != id && p.1 != id);
        }
    }

    pub fn passo(&mut self, dt: f32) {
        self.mundo.integration_parameters.dt = dt;
        self.mundo.integration_parameters.num_internal_pgs_iterations =
            if self.juntas.iter().any(Option::is_some) { 6 } else { 1 };
        self.mundo.step();
        for h in self.empurrados.drain(..) {
            if let Some(b) = self.mundo.bodies.get_mut(h) {
                b.reset_forces(false);
                b.reset_torques(false);
            }
        }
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

    pub fn velocidade_angular(&mut self, id: u32, w: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_angvel(w, true);
        }
    }

    pub fn impulso(&mut self, id: u32, x: f32, y: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_impulse(Vector::new(x, y), true);
        }
    }

    /// Impulso num ponto do mundo (x, y): também faz rodar o corpo.
    pub fn impulso_em(&mut self, id: u32, x: f32, y: f32, px: f32, py: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_impulse_at_point(Vector::new(x, y), Vector::new(px, py), true);
        }
    }

    /// Impulso angular (N·m·s).
    pub fn impulso_rodar(&mut self, id: u32, b: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_torque_impulse(b, true);
        }
    }

    /// Força constante durante o próximo passo, no centro ou num ponto do mundo (`no_ponto`), mais um binário.
    #[allow(clippy::too_many_arguments)]
    pub fn forca(&mut self, id: u32, x: f32, y: f32, no_ponto: bool, px: f32, py: f32, binario: f32) {
        if let Some(h) = self.corpo(id) {
            let (c, fo) = (&mut self.mundo.bodies[h], Vector::new(x, y));
            if no_ponto {
                c.add_force_at_point(fo, Vector::new(px, py), true);
            } else {
                c.add_force(fo, true);
            }
            if binario != 0.0 {
                c.add_torque(binario, true);
            }
            self.empurrados.push(h);
        }
    }

    /// Amortecimento linear e angular (travão do ar/água, 1/s).
    pub fn amortecer(&mut self, id: u32, linear: f32, angular: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_linear_damping(linear.max(0.0));
            self.mundo.bodies[h].set_angular_damping(angular.max(0.0));
        }
    }

    /// Multiplicador de gravidade neste corpo (0 = flutua, -1 = sobe como balão).
    pub fn escala_gravidade(&mut self, id: u32, escala: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_gravity_scale(escala, true);
        }
    }

    /// Corpos da mesma equipa (1 a 31) não chocam entre si. 0: chocam com todos.
    pub fn equipa(&mut self, id: u32, n: u32) {
        let Some(h) = self.corpo(id) else { return };
        let g = if n == 0 || n > 31 {
            InteractionGroups::all()
        } else {
            InteractionGroups::new(
                Group::from_bits_truncate(1 << n),
                Group::from_bits_truncate(!(1 << n)),
                InteractionTestMode::And,
            )
        };
        for c in self.mundo.bodies[h].colliders().to_vec() {
            self.mundo.colliders[c].set_collision_groups(g);
        }
    }

    /// Camadas 2D: «sou» são os bits das camadas deste corpo, «choco» os das camadas com que choca.
    pub fn camadas(&mut self, id: u32, sou: u32, choco: u32) {
        let Some(h) = self.corpo(id) else { return };
        let g = InteractionGroups::new(
            Group::from_bits_truncate(sou),
            Group::from_bits_truncate(choco),
            InteractionTestMode::And,
        );
        for c in self.mundo.bodies[h].colliders().to_vec() {
            self.mundo.colliders[c].set_collision_groups(g);
        }
    }

    pub fn massa(&self, id: u32) -> f32 {
        self.corpo(id)
            .map_or(0.0, |h| if self.mundo.bodies[h].is_dynamic() { self.mundo.bodies[h].mass() } else { 0.0 })
    }

    /// Devolve o id do primeiro corpo dinâmico que contém o ponto (x, y), ou -1.
    pub fn em_ponto(&self, x: f32, y: f32) -> i32 {
        let p = Vector::new(x, y);
        let filtro = QueryFilter::only_dynamic().exclude_sensors();
        let qp = self.mundo.query_pipeline_with_filter(filtro);
        for (ch, col) in qp.intersect_point(p) {
            let _ = ch;
            return col.user_data as i32;
        }
        -1
    }

    /// p = [tipo, suporte (-1: mundo), peça, x, y (âncora 1), ex, ey (eixo), chocam, x2, y2 (âncora 2), comprimento, rigidez, amortecimento]
    /// tipo: 0 soldada, 1 dobradiça, 2 calha, 3 corda, 4 mola.
    pub fn criar_junta(&mut self, p: &[f32]) -> i32 {
        let suporte = if p[1] < 0.0 { None } else { self.corpo(p[1] as u32) };
        let peca = if p[2] < 0.0 { None } else { self.corpo(p[2] as u32) };
        let (Some(b), true) = (peca, p[1] < 0.0 || suporte.is_some()) else { return -1 };
        if suporte == Some(b) {
            return -1;
        }
        let a = suporte.unwrap_or_else(|| self.chao());
        let p1 = Vector::new(p[3], p[4]);
        let p2 = Vector::new(p[8], p[9]);
        let mut eixo_vec = Vector::new(p[5], p[6]);
        if eixo_vec.length() < 1e-6 {
            eixo_vec = Vector::X;
        } else {
            eixo_vec = eixo_vec.normalize();
        }
        let tipo = p[0] as u32;
        let pa = *self.mundo.bodies[a].position();
        let pb = *self.mundo.bodies[b].position();
        let la1 = pa.inverse_transform_point(p1);
        let la2 = pb.inverse_transform_point(if tipo == 3 || tipo == 4 { p2 } else { p1 });

        let mut j: GenericJoint = match tipo {
            0 => FixedJointBuilder::new()
                .local_frame1(pa.inverse() * Pose::translation(p1.x, p1.y))
                .local_frame2(pb.inverse() * Pose::translation(p1.x, p1.y))
                .build()
                .into(),
            1 => RevoluteJointBuilder::new().local_anchor1(la1).local_anchor2(la2).build().into(),
            2 => {
                let eixo_local = (pa.rotation.inverse() * eixo_vec).normalize_or_zero();
                let dir = if eixo_local.length_squared() > 1e-6 { eixo_local } else { Vector::X };
                PrismaticJointBuilder::new(dir).local_anchor1(la1).local_anchor2(la2).build().into()
            }
            3 => {
                let comp = if p[10] > 0.0 { p[10] } else { (p2 - p1).length().max(0.01) };
                RopeJointBuilder::new(comp).local_anchor1(la1).local_anchor2(la2).build().into()
            }
            _ => {
                let comp = if p[10] > 0.0 { p[10] } else { (p2 - p1).length().max(0.01) };
                let rig = if p[11] > 0.0 { p[11] } else { 40.0 };
                let amort = if p[12] >= 0.0 { p[12] } else { 4.0 };
                SpringJointBuilder::new(comp, rig, amort)
                    .local_anchor1(la1)
                    .local_anchor2(la2)
                    .build()
                    .into()
            }
        };
        j.set_contacts_enabled(p[7] > 0.0);
        let eixo = match tipo {
            1 => Some(JointAxis::AngX),
            2 => Some(JointAxis::LinX),
            _ => None,
        };
        self.guardar_junta(j, tipo, [suporte, Some(b)], (a, b), eixo) as i32
    }

    /// modo: 0 solto, 1 velocidade (rad/s ou m/s), 2 posição (rad ou m).
    pub fn junta_motor(&mut self, id: u32, modo: u32, alvo: f32, forca: f32, rigidez: f32, amortecimento: f32) {
        let Some((h, Some(e))) = self.junta(id).map(|j| (j.h, j.eixo)) else { return };
        let Some(j) = self.mundo.impulse_joints.get_mut(h, true) else { return };
        let d = &mut j.data;
        d.set_motor_model(e, MotorModel::ForceBased);
        match modo {
            0 => {
                d.motor_axes.remove(e.into());
            }
            1 => {
                d.set_motor_velocity(e, alvo, amortecimento.max(0.1)).set_motor_max_force(e, forca.max(0.0));
            }
            _ => {
                d.set_motor_position(e, alvo, rigidez.max(0.1), amortecimento.max(0.1))
                    .set_motor_max_force(e, forca.max(0.0));
            }
        }
    }

    pub fn junta_limites(&mut self, id: u32, min: f32, max: f32) {
        let Some((h, Some(e))) = self.junta(id).map(|j| (j.h, j.eixo)) else { return };
        let Some(j) = self.mundo.impulse_joints.get_mut(h, true) else { return };
        if min <= max {
            j.data.set_limits(e, [min, max]);
        } else {
            j.data.limit_axes.remove(e.into());
        }
    }

    /// Puxa um ponto do mundo no corpo dinâmico com uma mola suave (MaoDoRato2D).
    #[allow(clippy::too_many_arguments)]
    pub fn agarrar(&mut self, id: u32, x: f32, y: f32, forca: f32, rigidez: f32, amortecimento: f32) -> i32 {
        let Some(b) = self.corpo(id) else { return -1 };
        if !self.mundo.bodies[b].is_dynamic() {
            return -1;
        }
        let p = Vector::new(x, y);
        let mao = self
            .mundo
            .insert_body(RigidBodyBuilder::kinematic_position_based().can_sleep(false).translation(p));
        let mut j = GenericJointBuilder::new(JointAxesMask::empty())
            .local_anchor2(self.mundo.bodies[b].position().inverse_transform_point(p))
            .build();
        for e in [JointAxis::LinX, JointAxis::LinY] {
            j.set_motor_model(e, MotorModel::ForceBased)
                .set_motor(e, 0.0, 0.0, rigidez, amortecimento)
                .set_motor_max_force(e, forca);
        }
        let i = self.guardar_junta(j, 7, [None, Some(b)], (mao, b), None);
        self.juntas[i as usize].as_mut().unwrap().mao = Some(mao);
        i as i32
    }

    pub fn junta_puxar(&mut self, id: u32, x: f32, y: f32) {
        if let Some(m) = self.junta(id).and_then(|j| j.mao) {
            self.mundo.bodies[m].set_next_kinematic_translation(Vector::new(x, y));
        }
    }

    pub fn remover_junta(&mut self, id: u32) {
        let Some(j) = self.juntas.get_mut(id as usize).and_then(Option::take) else { return };
        self.mundo.impulse_joints.remove(j.h, true);
        if let Some(m) = j.mao {
            self.mundo.remove_body(m);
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
            self.controlador
                .solve_character_collision_impulses(dt, &mut consultas, &*forma, massa, batidas.iter());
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

    /// Todos os corpos 2D que se sobrepõem a uma forma (0 caixa, 1 bola/círculo, 2 cápsula).
    /// Devolve grupos de 6 floats: [id, distancia, px, py, nx, ny], ordenados por distância.
    #[allow(clippy::too_many_arguments)]
    pub fn sobrepoem_forma(
        &self,
        forma: u32,
        px: f32,
        py: f32,
        angulo: f32,
        a: f32,
        b: f32,
        ignorar: &[u32],
        apenas: u32,
        atravessa: u32,
        fixos: bool,
        sensores: bool,
    ) -> Vec<f32> {
        let shape = forma_consulta_2d(forma, a, b);
        let pos = Pose::new(Vector::new(px, py), angulo);
        let centro = Vector::new(px, py);
        let filtro_base = if fixos { QueryFilter::only_fixed() } else { QueryFilter::default() };
        let filtro_base = if sensores { filtro_base } else { filtro_base.exclude_sensors() };
        let pred = |_h: ColliderHandle, col: &Collider| {
            passa_filtro_2d(col, ignorar, apenas, atravessa)
        };
        let filtro = filtro_base.predicate(&pred);
        let consultas = self.mundo.query_pipeline_with_filter(filtro);
        let mut achados: Vec<(f32, [f32; 6])> = Vec::new();
        for (_, col) in consultas.intersect_shape(pos, &*shape) {
            let id = col.user_data as f32;
            let col_pos = col.position();
            let (ponto, normal, dist) = match DefaultQueryDispatcher.contact(&(col_pos.inverse() * pos), col.shape(), &*shape, 0.01) {
                Ok(Some(t)) => {
                    let wp = col_pos.transform_point(t.point1);
                    let wn = (col_pos.rotation * t.normal1).normalize_or_zero();
                    let n = if wn.length_squared() > 1e-6 { wn } else { Vector::Y };
                    (wp, n, (wp - centro).length())
                }
                _ => {
                    let proj = col.shape().project_point(col_pos, centro, true);
                    let v = centro - proj.point;
                    let d = v.length();
                    let n = if d > 1e-6 { v / d } else { Vector::Y };
                    (proj.point, n, d)
                }
            };
            achados.push((dist, [id, dist, ponto.x, ponto.y, normal.x, normal.y]));
        }
        achados.sort_by(|x, y| x.0.total_cmp(&y.0));
        let mut saida = Vec::with_capacity(achados.len() * 6);
        for (_, item) in achados {
            saida.extend_from_slice(&item);
        }
        saida
    }

    /// Varre uma forma 2D (0 caixa, 1 bola/círculo, 2 cápsula) ao longo de um segmento.
    /// Devolve grupos de 6 floats: [id, distancia, px, py, nx, ny] (1 impacto, ou vários se «todos»).
    #[allow(clippy::too_many_arguments)]
    pub fn varrer_forma(
        &self,
        forma: u32,
        ox: f32,
        oy: f32,
        angulo: f32,
        dx: f32,
        dy: f32,
        max_dist: f32,
        a: f32,
        b: f32,
        ignorar: &[u32],
        apenas: u32,
        atravessa: u32,
        fixos: bool,
        sensores: bool,
        todos: bool,
    ) -> Vec<f32> {
        let dir_raw = Vector::new(dx, dy);
        let comp = dir_raw.length();
        if comp <= 1e-6 || max_dist <= 0.0 {
            let mut hits = self.sobrepoem_forma(forma, ox, oy, angulo, a, b, ignorar, apenas, atravessa, fixos, sensores);
            let passo = 6;
            let mut idx = 0;
            while idx + passo <= hits.len() {
                hits[idx + 1] = 0.0;
                idx += passo;
            }
            if !todos && hits.len() > passo {
                hits.truncate(passo);
            }
            return hits;
        }
        let dir = dir_raw / comp;
        let shape = forma_consulta_2d(forma, a, b);
        let pos = Pose::new(Vector::new(ox, oy), angulo);
        let opcoes = ShapeCastOptions {
            max_time_of_impact: max_dist,
            target_distance: 0.0,
            stop_at_penetration: true,
            compute_impact_geometry_on_penetration: true,
        };
        let mut vistos: Vec<ColliderHandle> = Vec::new();
        let mut saida: Vec<f32> = Vec::new();
        let limite = if todos { 64 } else { 1 };
        for _ in 0..limite {
            let filtro_base = if fixos { QueryFilter::only_fixed() } else { QueryFilter::default() };
            let filtro_base = if sensores { filtro_base } else { filtro_base.exclude_sensors() };
            let pred = |h: ColliderHandle, col: &Collider| {
                !vistos.contains(&h) && passa_filtro_2d(col, ignorar, apenas, atravessa)
            };
            let filtro = filtro_base.predicate(&pred);
            let consultas = self.mundo.query_pipeline_with_filter(filtro);
            let Some((h, hit)) = consultas.cast_shape(&pos, dir, &*shape, opcoes) else {
                break;
            };
            let col = &self.mundo.colliders[h];
            let n = if hit.normal1.length_squared() > 1e-6 {
                hit.normal1.normalize()
            } else {
                -dir
            };
            let p = hit.witness1;
            saida.extend_from_slice(&[col.user_data as f32, hit.time_of_impact, p.x, p.y, n.x, n.y]);
            if !todos {
                break;
            }
            vistos.push(h);
        }
        saida
    }

    /// Eventos desde a última leitura: grupos [começou(1)/acabou(0), a, b, sensor].
    pub fn eventos(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.eventos)
    }
}

/// Constrói a forma usada em sobrepoem_forma e varrer_forma (2D).
fn forma_consulta_2d(forma: u32, a: f32, b: f32) -> SharedShape {
    match forma {
        1 => SharedShape::ball(a.max(1e-4)),
        2 => SharedShape::capsule_y(b.max(1e-4), a.max(1e-4)),
        _ => SharedShape::cuboid(a.max(1e-4), b.max(1e-4)),
    }
}

/// Verifica se um collider 2D entra na consulta, respeitando semChoques, ignorar, apenas e atravessa.
fn passa_filtro_2d(col: &Collider, ignorar: &[u32], apenas: u32, atravessa: u32) -> bool {
    let grupos = col.collision_groups();
    if grupos.filter.bits() == 0 {
        return false;
    }
    let id = col.user_data as u32;
    if ignorar.contains(&id) {
        return false;
    }
    let m = grupos.memberships.bits();
    if apenas != 0 && (m == u32::MAX || (m & apenas) == 0) {
        return false;
    }
    if atravessa != 0 && m != u32::MAX && (m & atravessa) != 0 {
        return false;
    }
    true
}

impl Mundo2D {
    fn corpo(&self, id: u32) -> Option<RigidBodyHandle> {
        self.corpos.get(id as usize).copied().flatten().map(|c| c.0)
    }

    fn junta(&self, id: u32) -> Option<&Junta2D> {
        self.juntas.get(id as usize).and_then(Option::as_ref)
    }

    fn chao(&mut self) -> RigidBodyHandle {
        *self.chao.get_or_insert_with(|| self.mundo.insert_body(RigidBodyBuilder::fixed()))
    }

    fn guardar_junta(
        &mut self,
        j: GenericJoint,
        tipo: u32,
        corpos: [Option<RigidBodyHandle>; 2],
        par: (RigidBodyHandle, RigidBodyHandle),
        eixo: Option<JointAxis>,
    ) -> u32 {
        let h = self.mundo.impulse_joints.insert(par.0, par.1, j, true);
        let item = Junta2D { tipo, h, corpos, eixo, mao: None };
        let i = self.juntas.iter().position(Option::is_none).unwrap_or(self.juntas.len());
        if i == self.juntas.len() {
            self.juntas.push(Some(item));
        } else {
            self.juntas[i] = Some(item);
        }
        i as u32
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
