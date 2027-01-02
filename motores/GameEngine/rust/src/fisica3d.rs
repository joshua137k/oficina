use crate::varredura::Varredura;
use rapier3d::control::{CharacterCollision, EffectiveCharacterMovement, KinematicCharacterController};
use rapier3d::parry::query::details::ShapeCastOptions;
use rapier3d::parry::query::QueryDispatcher;
use rapier3d::prelude::*;
use wasm_bindgen::prelude::*;

/// Floats por corpo na saída: x, y, z, 1, qx, qy, qz, qw (o mesmo formato das instâncias do desenho 3D).
const PASSO: usize = 8;

/// Uma junta do jogo. `eixo`: onde o motor e os limites mexem (None: nada mexe).
struct Junta {
    tipo: u32,
    h: ImpulseJointHandle,
    /// None: o mundo.
    corpos: [Option<RigidBodyHandle>; 2],
    eixo: Option<JointAxis>,
    /// Copia: (junta, razão, desvio).
    copia: Option<(u32, f32, f32)>,
    /// Corpo escondido que o rato arrasta.
    mao: Option<RigidBodyHandle>,
    /// Motor de velocidade: [velocidade, rigidez, amortecimento, onde a junta devia estar agora (NaN: ainda não arrancou)].
    anda: Option<[f32; 4]>,
    pos: f32,
    leitura: Vec<f32>,
}

/// Mundo de física 3D. Os corpos são identificados por um número (id).
#[wasm_bindgen]
pub struct Mundo3D {
    mundo: PhysicsWorld,
    corpos: Vec<Option<(RigidBodyHandle, ColliderHandle)>>,
    livres: Vec<u32>,
    antes: Vec<[f32; 7]>,
    agora: Vec<[f32; 7]>,
    saida: Vec<f32>,
    pares: Vec<(u32, u32, u32)>,
    toques_personagem: Vec<(u32, u32, u32)>,
    eventos: Vec<u32>,
    controlador: KinematicCharacterController,
    /// Por id: o último movimento deste personagem acabou no chão.
    assente: Vec<bool>,
    juntas: Vec<Option<Junta>>,
    /// Corpo fixo sem forma, na origem: o suporte das juntas presas ao mundo.
    chao: Option<RigidBodyHandle>,
    /// Corpos com forças postas pelo jogo: valem só um passo.
    empurrados: Vec<RigidBodyHandle>,
}

#[wasm_bindgen]
impl Mundo3D {
    #[wasm_bindgen(constructor)]
    pub fn new(gx: f32, gy: f32, gz: f32) -> Mundo3D {
        let mut mundo = PhysicsWorld::new();
        mundo.gravity = Vector::new(gx, gy, gz);
        Mundo3D {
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
            assente: Vec::new(),
            juntas: Vec::new(),
            chao: None,
            empurrados: vec![],
        }
    }

    /// p = [tipo, forma, x, y, z, rx, ry, rz, a, b, c, densidade, atrito, ressalto, sensor, travarRotação, ccd]
    /// tipo: 0 fixo, 1 dinâmico, 2 cinemático. forma: 0 caixa (a,b,c = meias medidas), 1 bola (a = raio),
    /// 2 cápsula (a = raio, b = meia altura do cilindro), 3 cilindro (a = raio, b = meia altura).
    /// rx, ry, rz = eixo vezes ângulo (radianos).
    pub fn criar(&mut self, p: &[f32]) -> u32 {
        let id = self.livres.pop().unwrap_or(self.corpos.len() as u32);
        let corpo = match p[0] as u32 {
            0 => RigidBodyBuilder::fixed(),
            // um cinemático parado não pode adormecer: depois deixava de obedecer a novas posições
            2 => RigidBodyBuilder::kinematic_position_based().can_sleep(false),
            _ => RigidBodyBuilder::dynamic(),
        }
        .translation(Vector::new(p[2], p[3], p[4]))
        .rotation(Vector::new(p[5], p[6], p[7]))
        .ccd_enabled(p[16] > 0.0);
        let corpo = if p[15] > 0.0 { corpo.lock_rotations() } else { corpo };
        let sensor = p[14] > 0.0;
        let forma = match p[1] as u32 {
            1 => ColliderBuilder::ball(p[8]),
            2 => ColliderBuilder::capsule_y(p[9], p[8]),
            3 => ColliderBuilder::cylinder(p[9], p[8]),
            _ => ColliderBuilder::cuboid(p[8], p[9], p[10]),
        }
        .density(p[11])
        .friction(p[12])
        .restitution(p[13])
        .sensor(sensor)
        .active_collision_types(if sensor { ActiveCollisionTypes::all() } else { ActiveCollisionTypes::default() })
        .user_data(id as u128);
        self.registar(id, corpo, forma, [p[2], p[3], p[4]])
    }

    /// Corpo fixo feito de triângulos (terrenos, cenários). vertices: x,y,z...; indices: 3 por triângulo.
    /// Devolve o id, ou -1 se a malha não serve.
    #[allow(clippy::too_many_arguments)]
    pub fn criar_malha(&mut self, vertices: &[f32], indices: &[u32], x: f32, y: f32, z: f32, atrito: f32, ressalto: f32) -> i32 {
        let n = (vertices.len() / 3) as u32;
        if n == 0 || indices.len() < 3 || indices.iter().any(|&i| i >= n) {
            return -1;
        }
        let v = vertices.chunks_exact(3).map(|p| Vector::new(p[0], p[1], p[2])).collect();
        let t = indices.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect();
        // FIX_INTERNAL_EDGES: o que rola não tropeça nas arestas entre triângulos
        let Ok(forma) = ColliderBuilder::trimesh_with_flags(v, t, TriMeshFlags::FIX_INTERNAL_EDGES) else {
            return -1;
        };
        let id = self.livres.pop().unwrap_or(self.corpos.len() as u32);
        let corpo = RigidBodyBuilder::fixed().translation(Vector::new(x, y, z));
        let forma = forma.friction(atrito).restitution(ressalto).user_data(id as u128);
        self.registar(id, corpo, forma, [x, y, z]) as i32
    }

    fn registar(&mut self, id: u32, corpo: RigidBodyBuilder, forma: ColliderBuilder, pos: [f32; 3]) -> u32 {
        let par = self.mundo.insert(corpo, forma);
        let q = *self.mundo.bodies[par.0].rotation();
        let estado = [pos[0], pos[1], pos[2], q.x, q.y, q.z, q.w];
        let i = id as usize;
        if i == self.corpos.len() {
            self.corpos.push(Some(par));
            self.antes.push(estado);
            self.agora.push(estado);
            self.saida.resize(self.corpos.len() * PASSO, 0.0);
            self.assente.push(false);
        } else {
            self.assente[i] = false;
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
        // com juntas, mais voltas por subpasso: os motores e as correntes aguentam mais peso
        self.mundo.integration_parameters.num_internal_pgs_iterations = if self.juntas.iter().any(Option::is_some) { 6 } else { 1 };
        self.puxar_copias();
        self.puxar_motores(dt);
        self.mundo.step();
        for h in self.empurrados.drain(..) {
            if let Some(b) = self.mundo.bodies.get_mut(h) {
                b.reset_forces(false);
                b.reset_torques(false);
            }
        }
        self.ler_juntas(dt);
        for (i, c) in self.corpos.iter().enumerate() {
            let Some((h, _)) = c else { continue };
            let b = &self.mundo.bodies[*h];
            let t = b.translation();
            self.antes[i] = self.agora[i];
            let q = b.rotation();
            self.agora[i] = [t.x, t.y, t.z, q.x, q.y, q.z, q.w];
        }
        self.recolher_eventos();
    }

    /// Escreve na saída as posições entre o penúltimo e o último passo (alfa 0..1).
    pub fn interpolar(&mut self, alfa: f32) {
        for i in 0..self.corpos.len() {
            let (p, q) = (self.antes[i], self.agora[i]);
            let mut r = [0.0f32; 7];
            for k in 0..3 {
                r[k] = p[k] + (q[k] - p[k]) * alfa;
            }
            // quaterniões: caminho curto e normalização
            let ponto = p[3] * q[3] + p[4] * q[4] + p[5] * q[5] + p[6] * q[6];
            let sinal = if ponto < 0.0 { -1.0 } else { 1.0 };
            for k in 3..7 {
                r[k] = p[k] + (q[k] * sinal - p[k]) * alfa;
            }
            let n = (r[3] * r[3] + r[4] * r[4] + r[5] * r[5] + r[6] * r[6]).sqrt().max(1e-6);
            for k in 3..7 {
                r[k] /= n;
            }
            self.escrever(i, r);
        }
    }

    pub fn ponteiro(&self) -> *const f32 {
        self.saida.as_ptr()
    }

    pub fn comprimento(&self) -> usize {
        self.saida.len()
    }

    /// [x, y, z, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz]
    pub fn estado(&self, id: u32) -> Vec<f32> {
        match self.corpo(id) {
            Some(h) => {
                let b = &self.mundo.bodies[h];
                let (t, v, q, w) = (b.translation(), b.linvel(), b.rotation(), b.angvel());
                vec![t.x, t.y, t.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]
            }
            None => Vec::new(),
        }
    }

    pub fn velocidade(&mut self, id: u32, vx: f32, vy: f32, vz: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_linvel(Vector::new(vx, vy, vz), true);
        }
    }

    pub fn impulso(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_impulse(Vector::new(x, y, z), true);
        }
    }

    /// Força constante durante o próximo passo, no centro ou num ponto do mundo (`no_ponto`), mais um binário. Várias somam-se.
    #[allow(clippy::too_many_arguments)]
    pub fn forca(&mut self, id: u32, x: f32, y: f32, z: f32, no_ponto: bool, px: f32, py: f32, pz: f32, bx: f32, by: f32, bz: f32) {
        if let Some(h) = self.corpo(id) {
            let (c, fo) = (&mut self.mundo.bodies[h], Vector::new(x, y, z));
            if no_ponto {
                c.add_force_at_point(fo, Vector::new(px, py, pz), true);
            } else {
                c.add_force(fo, true);
            }
            c.add_torque(Vector::new(bx, by, bz), true);
            self.empurrados.push(h);
        }
    }

    /// Travão do ar e do atrito interno (1/s), na velocidade e na rotação. 0: nenhum.
    pub fn amortecer(&mut self, id: u32, linear: f32, angular: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_linear_damping(linear.max(0.0));
            self.mundo.bodies[h].set_angular_damping(angular.max(0.0));
        }
    }

    /// Impulso num ponto do mundo: também faz rodar.
    #[allow(clippy::too_many_arguments)]
    pub fn impulso_em(&mut self, id: u32, x: f32, y: f32, z: f32, px: f32, py: f32, pz: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_impulse_at_point(Vector::new(x, y, z), Vector::new(px, py, pz), true);
        }
    }

    /// Impulso de rotação (N·m·s), no mundo.
    pub fn impulso_rodar(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].apply_torque_impulse(Vector::new(x, y, z), true);
        }
    }

    /// Corpos da mesma equipa (1 a 31) não chocam entre si. 0: chocam com todos.
    pub fn equipa(&mut self, id: u32, n: u32) {
        let Some(h) = self.corpo(id) else { return };
        let g = if n == 0 || n > 31 {
            InteractionGroups::all()
        } else {
            InteractionGroups::new(Group::from_bits_truncate(1 << n), Group::from_bits_truncate(!(1 << n)), InteractionTestMode::And)
        };
        let formas = self.mundo.bodies[h].colliders().to_vec();
        for c in formas {
            self.mundo.colliders[c].set_collision_groups(g);
        }
    }

    /// Camadas: «sou» são os bits das camadas deste corpo, «choco» os das camadas com que choca. Dois corpos chocam se cada um aceitar o outro.
    pub fn camadas(&mut self, id: u32, sou: u32, choco: u32) {
        let Some(h) = self.corpo(id) else { return };
        let g = InteractionGroups::new(Group::from_bits_truncate(sou), Group::from_bits_truncate(choco), InteractionTestMode::And);
        for c in self.mundo.bodies[h].colliders().to_vec() {
            self.mundo.colliders[c].set_collision_groups(g);
        }
    }

    pub fn massa(&self, id: u32) -> f32 {
        self.corpo(id).map_or(0.0, |h| if self.mundo.bodies[h].is_dynamic() { self.mundo.bodies[h].mass() } else { 0.0 })
    }

    /// p = [tipo, suporte (-1: o mundo), peça, x, y, z (ponto), ex, ey, ez (eixo), chocam, x2, y2, z2, comprimento]
    /// tipo: 0 soldada, 1 dobradiça, 2 calha, 3 rótula, 4 cilíndrica (roda e desliza), 5 corda (ponto no suporte, ponto 2 na peça).
    /// Devolve o id da junta, ou -1.
    pub fn criar_junta(&mut self, p: &[f32]) -> i32 {
        let suporte = if p[1] < 0.0 { None } else { self.corpo(p[1] as u32) };
        let peca = if p[2] < 0.0 { None } else { self.corpo(p[2] as u32) };
        let (Some(b), true) = (peca, p[1] < 0.0 || suporte.is_some()) else { return -1 };
        if suporte == Some(b) {
            return -1;
        }
        let a = suporte.unwrap_or_else(|| self.chao());
        let (x, x2, mut e) = (Vector::new(p[3], p[4], p[5]), Vector::new(p[10], p[11], p[12]), Vector::new(p[6], p[7], p[8]));
        if e.length() < 1e-6 {
            e = Vector::Y;
        }
        let (tipo, pa, pb) = (p[0] as u32, *self.mundo.bodies[a].position(), *self.mundo.bodies[b].position());
        use JointAxesMask as M;
        let presos = match tipo {
            0 => M::LOCKED_FIXED_AXES,
            1 => M::LOCKED_REVOLUTE_AXES,
            2 => M::LOCKED_PRISMATIC_AXES,
            3 => M::LOCKED_SPHERICAL_AXES,
            4 => M::LIN_Y | M::LIN_Z | M::ANG_Y | M::ANG_Z,
            _ => M::empty(),
        };
        let mut j: GenericJoint = if tipo == 5 {
            RopeJointBuilder::new(p[13].max(0.001)).local_anchor1(pa.inverse_transform_point(x)).local_anchor2(pb.inverse_transform_point(x2)).into()
        } else {
            let quadro = Pose::from_parts(x, GenericJoint::complete_ang_frame(e.normalize()));
            GenericJointBuilder::new(presos).local_frame1(pa.inverse() * quadro).local_frame2(pb.inverse() * quadro).build()
        };
        j.set_contacts_enabled(p[9] > 0.0);
        let eixo = match tipo { 1 => Some(JointAxis::AngX), 2 | 4 => Some(JointAxis::LinX), _ => None };
        self.guardar_junta(j, tipo, [suporte, Some(b)], (a, b), eixo) as i32
    }

    /// modo: 0 solto, 1 velocidade (alvo em rad/s ou m/s), 2 posição (mola para o alvo, com rigidez e amortecimento).
    pub fn junta_motor(&mut self, id: u32, modo: u32, alvo: f32, forca: f32, rigidez: f32, amortecimento: f32) {
        let Some((h, Some(e))) = self.junta(id).map(|j| (j.h, j.eixo)) else { return };
        self.juntas[id as usize].as_mut().unwrap().anda = (modo == 1).then_some([alvo, rigidez, amortecimento, f32::NAN]);
        let Some(j) = self.mundo.impulse_joints.get_mut(h, true) else { return };
        let d = &mut j.data;
        d.set_motor_model(e, MotorModel::ForceBased);
        match modo {
            0 => { d.motor_axes.remove(e.into()); }
            // a posição pedida anda a essa velocidade (ver puxar_motores): só com a velocidade, o peso fazia-a escorregar
            1 => { d.set_motor(e, 0.0, alvo, 0.0, amortecimento).set_motor_max_force(e, forca); }
            _ => { d.set_motor(e, volta(e, alvo), 0.0, rigidez, amortecimento).set_motor_max_force(e, forca); }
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

    /// A junta `id` segue razao × (junta `de`) + desvio. No Rapier é um motor forte: a força não volta para a outra.
    pub fn junta_copiar(&mut self, id: u32, de: u32, razao: f32, desvio: f32) -> i32 {
        let mexe = |s: &Self, i: u32| s.junta(i).is_some_and(|j| j.eixo.is_some());
        if id == de || !mexe(self, id) || !mexe(self, de) {
            return -1;
        }
        self.juntas[id as usize].as_mut().unwrap().copia = Some((de, razao, desvio));
        id as i32
    }

    /// Muda o comprimento de uma corda (guincho).
    pub fn junta_comprimento(&mut self, id: u32, l: f32) {
        let Some((5, h)) = self.junta(id).map(|j| (j.tipo, j.h)) else { return };
        if let Some(j) = self.mundo.impulse_joints.get_mut(h, true) {
            j.data.set_limits(JointAxis::LinX, [0.0, l.max(0.001)]);
        }
    }

    /// [posição, velocidade, força do motor, força do batente, fx, fy, fz, bx, by, bz]: a força e o binário que a junta faz na peça.
    pub fn junta_estado(&self, id: u32) -> Vec<f32> {
        self.junta(id).map_or(Vec::new(), |j| j.leitura.clone())
    }

    /// Puxa o ponto (do mundo) do corpo com uma mola até `forca` newtons. Devolve o id, para junta_puxar e remover_junta.
    #[allow(clippy::too_many_arguments)]
    pub fn agarrar(&mut self, id: u32, x: f32, y: f32, z: f32, forca: f32, rigidez: f32, amortecimento: f32) -> i32 {
        let Some(b) = self.corpo(id) else { return -1 };
        if !self.mundo.bodies[b].is_dynamic() {
            return -1;
        }
        let p = Vector::new(x, y, z);
        let mao = self.mundo.insert_body(RigidBodyBuilder::kinematic_position_based().can_sleep(false).translation(p));
        let mut j = GenericJointBuilder::new(JointAxesMask::empty()).local_anchor2(self.mundo.bodies[b].position().inverse_transform_point(p)).build();
        for e in [JointAxis::LinX, JointAxis::LinY, JointAxis::LinZ] {
            j.set_motor_model(e, MotorModel::ForceBased).set_motor(e, 0.0, 0.0, rigidez, amortecimento).set_motor_max_force(e, forca);
        }
        let i = self.guardar_junta(j, 7, [None, Some(b)], (mao, b), None);
        self.juntas[i as usize].as_mut().unwrap().mao = Some(mao);
        i as i32
    }

    pub fn junta_puxar(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if let Some(m) = self.junta(id).and_then(|j| j.mao) {
            self.mundo.bodies[m].set_next_kinematic_translation(Vector::new(x, y, z));
        }
    }

    pub fn remover_junta(&mut self, id: u32) {
        let Some(j) = self.juntas.get_mut(id as usize).and_then(Option::take) else { return };
        self.mundo.impulse_joints.remove(j.h, true);
        if let Some(m) = j.mao {
            self.mundo.remove_body(m);
        }
        for k in 0..self.juntas.len() {
            if self.juntas[k].as_ref().is_some_and(|x| x.copia.is_some_and(|c| c.0 == id)) {
                self.juntas[k].as_mut().unwrap().copia = None;
                self.junta_motor(k as u32, 0, 0.0, 0.0, 0.0, 0.0);
            }
        }
    }

    /// Teletransporta (sem interpolação) e pára o corpo.
    pub fn posicao(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if let Some(h) = self.corpo(id) {
            let b = &mut self.mundo.bodies[h];
            b.set_translation(Vector::new(x, y, z), true);
            b.set_next_kinematic_translation(Vector::new(x, y, z));
            b.set_linvel(Vector::new(0.0, 0.0, 0.0), true);
            let i = id as usize;
            self.agora[i][0] = x;
            self.agora[i][1] = y;
            self.agora[i][2] = z;
            self.antes[i] = self.agora[i];
        }
    }

    /// Corpo cinemático (plataforma móvel): vai para este ponto no próximo passo.
    pub fn mover_para(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if let Some(h) = self.corpo(id) {
            self.mundo.bodies[h].set_next_kinematic_translation(Vector::new(x, y, z));
        }
    }

    /// Move um personagem cinemático sem atravessar nada. Devolve 1 se está no chão, +2 se escorrega.
    pub fn mover_personagem(&mut self, id: u32, dx: f32, dy: f32, dz: f32, dt: f32) -> u32 {
        let Some(&Some((h, ch))) = self.corpos.get(id as usize) else { return 0 };
        let forma = self.mundo.colliders[ch].shared_shape().clone();
        let mut pos = *self.mundo.colliders[ch].position();
        let filtro = QueryFilter::default().exclude_rigid_body(h).exclude_sensors().groups(self.mundo.colliders[ch].collision_groups());
        // Quem está no chão anda primeiro e só depois aperta para baixo. Num só movimento, o aperto
        // comia a subida: a 0,9 m/s o personagem não subia uma rampa de 15°.
        let andar = Vector::new(dx, 0.0, dz);
        let em_dois = self.assente[id as usize] && dy < 0.0 && andar != Vector::ZERO;
        let partes = if em_dois { vec![andar, Vector::new(0.0, dy, 0.0)] } else { vec![Vector::new(dx, dy, dz)] };
        let mut batidas: Vec<CharacterCollision> = Vec::new();
        let mut feito = Vector::ZERO;
        let (mut no_chao, mut escorrega) = (false, false);
        for parte in partes {
            let mov = self.varrer(dt, filtro, &*forma, &pos, parte, &mut batidas);
            pos.translation += mov.translation;
            feito += mov.translation;
            no_chao = mov.grounded;
            escorrega |= mov.is_sliding_down_slope;
        }
        self.assente[id as usize] = no_chao;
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
        let alvo = self.mundo.bodies[h].translation() + feito;
        self.mundo.bodies[h].set_next_kinematic_translation(alvo);
        (no_chao as u32) | ((escorrega as u32) << 1)
    }

    /// Como mover_personagem, mas fica logo feito: estado() já dá o sítio novo, antes do passo.
    pub fn mover_ja(&mut self, id: u32, dx: f32, dy: f32, dz: f32, dt: f32) -> u32 {
        let toques = self.mover_personagem(id, dx, dy, dz, dt);
        let Some(&Some((h, ch))) = self.corpos.get(id as usize) else { return 0 };
        let para = self.mundo.bodies[h].next_position().translation;
        let b = &mut self.mundo.bodies[h];
        b.set_translation(para, true);
        b.set_next_kinematic_translation(para);
        // o próximo movimento, ainda antes do passo, parte da forma no sítio novo
        let mut forma = *self.mundo.colliders[ch].position();
        forma.translation = para;
        self.mundo.colliders[ch].set_position(forma);
        let i = id as usize;
        self.agora[i][0] = para.x;
        self.agora[i][1] = para.y;
        self.agora[i][2] = para.z;
        self.antes[i] = self.agora[i];
        toques
    }

    /// [id, distância, nx, ny, nz] do primeiro corpo atingido, ou vazio.
    #[allow(clippy::too_many_arguments)]
    pub fn raio(&self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max: f32, ignorar: i32) -> Vec<f32> {
        let mut filtro = QueryFilter::default().exclude_sensors();
        if ignorar >= 0 {
            if let Some(h) = self.corpo(ignorar as u32) {
                filtro = filtro.exclude_rigid_body(h);
            }
        }
        let raio = Ray::new(Vector::new(ox, oy, oz), Vector::new(dx, dy, dz));
        match self.mundo.cast_ray_and_get_normal(&raio, max, true, filtro) {
            Some((c, r)) => vec![self.mundo.colliders[c].user_data as f32, r.time_of_impact, r.normal.x, r.normal.y, r.normal.z],
            None => Vec::new(),
        }
    }

    /// Como raio, só contra as camadas de «choco» e, com «fixos», só contra o que nunca se mexe.
    #[allow(clippy::too_many_arguments)]
    pub fn raio_em(&self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max: f32, ignorar: i32, choco: u32, fixos: bool) -> Vec<f32> {
        let mut filtro = if fixos { QueryFilter::only_fixed() } else { QueryFilter::default() };
        filtro = filtro.exclude_sensors().groups(InteractionGroups::new(Group::ALL, Group::from_bits_truncate(choco), InteractionTestMode::And));
        if ignorar >= 0 {
            if let Some(h) = self.corpo(ignorar as u32) {
                filtro = filtro.exclude_rigid_body(h);
            }
        }
        let raio = Ray::new(Vector::new(ox, oy, oz), Vector::new(dx, dy, dz));
        match self.mundo.cast_ray_and_get_normal(&raio, max, true, filtro) {
            Some((c, r)) => vec![self.mundo.colliders[c].user_data as f32, r.time_of_impact, r.normal.x, r.normal.y, r.normal.z],
            None => Vec::new(),
        }
    }

    /// Todos os corpos que se sobrepõem a uma forma (0 caixa, 1 bola, 2 cápsula, 3 cilindro), incluindo malhas.
    /// Devolve grupos de 8 floats: [id, distancia, px, py, pz, nx, ny, nz], ordenados por distância.
    #[allow(clippy::too_many_arguments)]
    pub fn sobrepoem_forma(
        &self,
        forma: u32,
        px: f32,
        py: f32,
        pz: f32,
        rx: f32,
        ry: f32,
        rz: f32,
        a: f32,
        b: f32,
        c: f32,
        ignorar: &[u32],
        apenas: u32,
        atravessa: u32,
        fixos: bool,
        sensores: bool,
    ) -> Vec<f32> {
        let shape = forma_consulta_3d(forma, a, b, c);
        let pos = pose_consulta_3d(px, py, pz, rx, ry, rz);
        let centro = Vector::new(px, py, pz);
        let filtro_base = if fixos { QueryFilter::only_fixed() } else { QueryFilter::default() };
        let filtro_base = if sensores { filtro_base } else { filtro_base.exclude_sensors() };
        let pred = |_h: ColliderHandle, col: &Collider| {
            passa_filtro_3d(col, ignorar, apenas, atravessa)
        };
        let filtro = filtro_base.predicate(&pred);
        let consultas = self
            .mundo
            .broad_phase
            .as_query_pipeline(&Varredura, &self.mundo.bodies, &self.mundo.colliders, filtro);
        let mut achados: Vec<(f32, [f32; 8])> = Vec::new();
        for (_, col) in consultas.intersect_shape(pos, &*shape) {
            let id = col.user_data as f32;
            let col_pos = col.position();
            let (ponto, normal, dist) = match Varredura.contact(&(col_pos.inverse() * pos), col.shape(), &*shape, 0.01) {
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
            achados.push((dist, [id, dist, ponto.x, ponto.y, ponto.z, normal.x, normal.y, normal.z]));
        }
        achados.sort_by(|x, y| x.0.total_cmp(&y.0));
        let mut saida = Vec::with_capacity(achados.len() * 8);
        for (_, item) in achados {
            saida.extend_from_slice(&item);
        }
        saida
    }

    /// Varre uma forma (0 caixa, 1 bola, 2 cápsula, 3 cilindro) ao longo de um segmento.
    /// Devolve grupos de 8 floats: [id, distancia, px, py, pz, nx, ny, nz] (1 impacto, ou vários se «todos»).
    #[allow(clippy::too_many_arguments)]
    pub fn varrer_forma(
        &self,
        forma: u32,
        ox: f32,
        oy: f32,
        oz: f32,
        rx: f32,
        ry: f32,
        rz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_dist: f32,
        a: f32,
        b: f32,
        c: f32,
        ignorar: &[u32],
        apenas: u32,
        atravessa: u32,
        fixos: bool,
        sensores: bool,
        todos: bool,
    ) -> Vec<f32> {
        let dir_raw = Vector::new(dx, dy, dz);
        let comp = dir_raw.length();
        if comp <= 1e-6 || max_dist <= 0.0 {
            let mut hits = self.sobrepoem_forma(forma, ox, oy, oz, rx, ry, rz, a, b, c, ignorar, apenas, atravessa, fixos, sensores);
            let passo = 8;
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
        let shape = forma_consulta_3d(forma, a, b, c);
        let pos = pose_consulta_3d(ox, oy, oz, rx, ry, rz);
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
                !vistos.contains(&h) && passa_filtro_3d(col, ignorar, apenas, atravessa)
            };
            let filtro = filtro_base.predicate(&pred);
            let consultas = self
                .mundo
                .broad_phase
                .as_query_pipeline(&Varredura, &self.mundo.bodies, &self.mundo.colliders, filtro);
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
            saida.extend_from_slice(&[
                col.user_data as f32,
                hit.time_of_impact,
                p.x,
                p.y,
                p.z,
                n.x,
                n.y,
                n.z,
            ]);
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

/// Constrói a forma usada em sobrepoem_forma e varrer_forma.
fn forma_consulta_3d(forma: u32, a: f32, b: f32, c: f32) -> SharedShape {
    match forma {
        1 => SharedShape::ball(a.max(1e-4)),
        2 => SharedShape::capsule_y(b.max(1e-4), a.max(1e-4)),
        3 => SharedShape::cylinder(b.max(1e-4), a.max(1e-4)),
        _ => SharedShape::cuboid(a.max(1e-4), b.max(1e-4), c.max(1e-4)),
    }
}

/// Constrói a pose (posição + rotação eixo*ângulo) para consultas 3D.
fn pose_consulta_3d(px: f32, py: f32, pz: f32, rx: f32, ry: f32, rz: f32) -> Pose {
    let eixo = Vector::new(rx, ry, rz);
    let rot = if eixo.length_squared() > 1e-12 {
        Rotation::from_scaled_axis(eixo)
    } else {
        Rotation::IDENTITY
    };
    Pose::from_parts(Vector::new(px, py, pz), rot)
}

/// Verifica se um collider entra na consulta, respeitando semChoques, ignorar, apenas e atravessa.
fn passa_filtro_3d(col: &Collider, ignorar: &[u32], apenas: u32, atravessa: u32) -> bool {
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

/// O Rapier só compara ângulos a menos de uma volta.
fn volta(e: JointAxis, x: f32) -> f32 {
    if e == JointAxis::AngX { (x + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU) - std::f32::consts::PI } else { x }
}

impl Mundo3D {
    /// Um movimento do personagem, com a nossa varredura (ver varredura.rs).
    fn varrer(
        &self,
        dt: f32,
        filtro: QueryFilter,
        forma: &dyn Shape,
        pos: &Pose,
        desejado: Vector,
        batidas: &mut Vec<CharacterCollision>,
    ) -> EffectiveCharacterMovement {
        let consultas = self.mundo.broad_phase.as_query_pipeline(&Varredura, &self.mundo.bodies, &self.mundo.colliders, filtro);
        self.controlador.move_shape(dt, &consultas, forma, pos, desejado, |c| batidas.push(c))
    }

    fn junta(&self, id: u32) -> Option<&Junta> {
        self.juntas.get(id as usize).and_then(Option::as_ref)
    }

    fn chao(&mut self) -> RigidBodyHandle {
        match self.chao {
            Some(h) => h,
            None => {
                let h = self.mundo.insert_body(RigidBodyBuilder::fixed());
                self.chao = Some(h);
                h
            }
        }
    }

    fn guardar_junta(&mut self, j: GenericJoint, tipo: u32, corpos: [Option<RigidBodyHandle>; 2], (a, b): (RigidBodyHandle, RigidBodyHandle), eixo: Option<JointAxis>) -> u32 {
        let h = self.mundo.impulse_joints.insert(a, b, j, true);
        let id = self.juntas.iter().position(Option::is_none).unwrap_or(self.juntas.len());
        if id == self.juntas.len() {
            self.juntas.push(None);
        }
        self.juntas[id] = Some(Junta { tipo, h, corpos, eixo, copia: None, mao: None, anda: None, pos: 0.0, leitura: Vec::new() });
        id as u32
    }

    fn puxar_copias(&mut self) {
        for k in 0..self.juntas.len() {
            let Some((h, Some(e), Some((de, razao, desvio)))) = self.juntas[k].as_ref().map(|j| (j.h, j.eixo, j.copia)) else { continue };
            let Some(l) = self.junta(de).map(|j| (j.pos, j.leitura.get(1).copied().unwrap_or(0.0))) else { continue };
            if let Some(j) = self.mundo.impulse_joints.get_mut(h, true) {
                j.data.set_motor_model(e, MotorModel::AccelerationBased).set_motor(e, volta(e, razao * l.0 + desvio), razao * l.1, 1.0e4, 200.0).set_motor_max_force(e, f32::MAX);
            }
        }
    }

    fn puxar_motores(&mut self, dt: f32) {
        for j in self.juntas.iter_mut().flatten() {
            let (Some([v, k, c, onde]), Some(e)) = (j.anda.as_mut(), j.eixo) else { continue };
            // com a força no máximo, a posição pedida não foge
            let folga = 0.08 + v.abs() * dt * 2.0;
            *onde = if onde.is_nan() { j.pos } else { onde.clamp(j.pos - folga, j.pos + folga) } + *v * dt;
            let dorme = self.mundo.impulse_joints.get(j.h).is_some_and(|i| self.mundo.bodies[i.body2()].is_sleeping());
            if let (Some(i), false) = (self.mundo.impulse_joints.get_mut(j.h, *v != 0.0), dorme && *v == 0.0) {
                i.data.set_motor(e, volta(e, *onde), *v, *k, *c);
            }
        }
    }

    fn ler_juntas(&mut self, dt: f32) {
        let k = -(self.mundo.integration_parameters.num_solver_iterations as f32) / dt;
        for j in self.juntas.iter().flatten().filter(|j| j.tipo == 7) {
            // o que está agarrado não fica a baloiçar para sempre
            if let Some(b) = j.corpos[1].and_then(|h| self.mundo.bodies.get_mut(h)) {
                let w = b.angvel() * (-3.0 * dt).exp();
                b.set_angvel(w, false);
            }
        }
        for j in self.juntas.iter_mut().flatten() {
            let Some(i) = self.mundo.impulse_joints.get(j.h) else { continue };
            let (a, b) = (&self.mundo.bodies[i.body1()], &self.mundo.bodies[i.body2()]);
            let (qa, qb) = (a.position() * i.data.local_frame1, b.position() * i.data.local_frame2);
            let (e, d) = (qa.rotation * Vector::X, qb.translation - qa.translation);
            let dv = b.velocity_at_point(qb.translation) - a.velocity_at_point(qb.translation);
            let vel = match j.eixo {
                Some(JointAxis::AngX) => {
                    let r = qa.rotation.inverse() * qb.rotation;
                    let t = 2.0 * r.x.atan2(r.w);
                    let volta = std::f32::consts::TAU;
                    j.pos = t + ((j.pos - t) / volta).round() * volta;
                    (b.angvel() - a.angvel()).dot(e)
                }
                Some(_) => {
                    j.pos = d.dot(e);
                    dv.dot(e)
                }
                None => {
                    j.pos = d.length();
                    if j.pos > 1e-6 { dv.dot(d) / j.pos } else { 0.0 }
                }
            };
            let motor = j.eixo.map_or(0.0, |e| i.data.motors[e as usize].impulse * k);
            let mut batente = if j.tipo == 5 { i.data.limits[0].impulse * k } else { j.eixo.map_or(0.0, |e| i.data.limits[e as usize].impulse * k) };
            let im = &i.impulses;
            let (mut fo, mut bi) = (qa.rotation * Vector::new(im[0], im[1], im[2]) * k, qa.rotation * Vector::new(im[3], im[4], im[5]) * k);
            if j.tipo == 7 {
                let m = &i.data.motors;
                fo = Vector::new(m[0].impulse, m[1].impulse, m[2].impulse) * k;
            }
            if j.tipo == 5 {
                batente = batente.abs();
                fo = if j.pos > 1e-6 { d * (-batente / j.pos) } else { Vector::ZERO };
                bi = Vector::ZERO;
            }
            j.leitura = vec![j.pos, vel, motor, batente, fo.x, fo.y, fo.z, bi.x, bi.y, bi.z];
        }
    }

    fn corpo(&self, id: u32) -> Option<RigidBodyHandle> {
        self.corpos.get(id as usize).copied().flatten().map(|c| c.0)
    }

    fn escrever(&mut self, i: usize, e: [f32; 7]) {
        let s = &mut self.saida[i * PASSO..i * PASSO + PASSO];
        s[..3].copy_from_slice(&e[..3]);
        s[3] = 1.0;
        s[4..].copy_from_slice(&e[3..]);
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
