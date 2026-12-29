// Envia a cena para a placa gráfica e acumula amostras em faixas pequenas,
// para o Windows nunca dar o motor gráfico como bloqueado.
use crate::cena::{Camara, Preparada};
use crate::mat::*;
use wgpu::util::DeviceExt;

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Zeroable, bytemuck::Pod)]
pub struct Uniforme {
    pub cam_o: [f32; 4],
    pub cam_ll: [f32; 4],
    pub cam_h: [f32; 4],
    pub cam_v: [f32; 4],
    pub cam_r: [f32; 4],
    pub cam_u: [f32; 4],
    pub dims: [u32; 4],
    pub cont: [u32; 4],
    pub ceu: [f32; 4],
    pub chao: [f32; 4],
    pub fundo: [f32; 4],
    pub nevoa: [f32; 4],
    pub sonda_o: [f32; 4],
    pub sonda_p: [f32; 4],
    pub sonda_n: [u32; 4],
    pub faixa: [u32; 4],
}

pub struct Gpu {
    dev: wgpu::Device,
    fila: wgpu::Queue,
    pipe: wgpu::ComputePipeline,
    pub nome: String,
}

pub struct Alvo {
    pub largura: u32,
    pub altura: u32,
    ub: wgpu::Buffer,
    accum: wgpu::Buffer,
    aux: wgpu::Buffer,
    grupo: wgpu::BindGroup,
}

pub struct Resultado {
    pub cor: Vec<[f32; 3]>,
    pub albedo: Vec<[f32; 3]>,
    pub normal: Vec<[f32; 3]>,
    pub dist: Vec<f32>,
    pub costas: Vec<f32>,
}

impl Gpu {
    pub fn nova() -> Result<Gpu, String> {
        let inst = wgpu::Instance::new(&wgpu::InstanceDescriptor::default());
        let ad = pollster::block_on(inst.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            ..Default::default()
        }))
        .ok_or("não encontrei nenhuma placa gráfica")?;
        let (dev, fila) = pollster::block_on(ad.request_device(
            &wgpu::DeviceDescriptor { required_limits: ad.limits(), ..Default::default() },
            None,
        ))
        .map_err(|e| e.to_string())?;
        let modulo = dev.create_shader_module(wgpu::include_wgsl!("tracar.wgsl"));
        let pipe = dev.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("tracar"),
            layout: None,
            module: &modulo,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        let i = ad.get_info();
        Ok(Gpu { nome: format!("{} ({:?})", i.name, i.backend), dev, fila, pipe })
    }

    fn buffer<T: bytemuck::Pod>(&self, dados: &[T], vazio: usize) -> wgpu::Buffer {
        let zeros = vec![0u8; vazio];
        let conteudo: &[u8] = if dados.is_empty() { &zeros } else { bytemuck::cast_slice(dados) };
        self.dev.create_buffer_init(&wgpu::util::BufferInitDescriptor { label: None, contents: conteudo, usage: wgpu::BufferUsages::STORAGE })
    }

    pub fn preparar(&self, cena: &Preparada, largura: u32, altura: u32) -> Alvo {
        let n = (largura * altura) as u64;
        let saida = |tam: u64| {
            self.dev.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: tam,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
                mapped_at_creation: false,
            })
        };
        let ub = self.dev.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: std::mem::size_of::<Uniforme>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let accum = saida(n * 16);
        let aux = saida(n * 32);
        let fixos = [
            self.buffer(&cena.tris, 112),
            self.buffer(&cena.nos, 32),
            self.buffer(&cena.mats, 64),
            self.buffer(&cena.tex, 16),
            self.buffer(&cena.emis, 16),
            self.buffer(&cena.luzes, 64),
        ];
        let mut ent = vec![wgpu::BindGroupEntry { binding: 0, resource: ub.as_entire_binding() }];
        for (i, b) in fixos.iter().enumerate() {
            ent.push(wgpu::BindGroupEntry { binding: 1 + i as u32, resource: b.as_entire_binding() });
        }
        ent.push(wgpu::BindGroupEntry { binding: 7, resource: accum.as_entire_binding() });
        ent.push(wgpu::BindGroupEntry { binding: 8, resource: aux.as_entire_binding() });
        let grupo = self.dev.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &self.pipe.get_bind_group_layout(0), entries: &ent });
        Alvo { largura, altura, ub, accum, aux, grupo }
    }

    /// Soma `quantas` amostras a partir da amostra `inicio`.
    pub fn acumular(&self, alvo: &Alvo, mut u: Uniforme, inicio: u32, quantas: u32) {
        // cerca de 250 mil caminhos por envio
        let por_envio = (250_000 / alvo.largura.max(1)).max(8) / 8 * 8;
        for a in inicio..inicio + quantas {
            let mut y = 0;
            while y < alvo.altura {
                let fim = (y + por_envio.max(8)).min(alvo.altura);
                u.dims = [alvo.largura, alvo.altura, a, 1];
                u.faixa = [y, fim, u.faixa[2], 0];
                self.fila.write_buffer(&alvo.ub, 0, bytemuck::bytes_of(&u));
                let mut enc = self.dev.create_command_encoder(&Default::default());
                {
                    let mut p = enc.begin_compute_pass(&Default::default());
                    p.set_pipeline(&self.pipe);
                    p.set_bind_group(0, &alvo.grupo, &[]);
                    p.dispatch_workgroups(alvo.largura.div_ceil(8), (fim - y).div_ceil(8), 1);
                }
                self.fila.submit([enc.finish()]);
                y = fim;
            }
            if a % 4 == 3 {
                self.dev.poll(wgpu::Maintain::Wait);
            }
        }
        self.dev.poll(wgpu::Maintain::Wait);
    }

    fn ler_buffer(&self, b: &wgpu::Buffer) -> Vec<[f32; 4]> {
        let copia = self.dev.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: b.size(),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = self.dev.create_command_encoder(&Default::default());
        enc.copy_buffer_to_buffer(b, 0, &copia, 0, b.size());
        self.fila.submit([enc.finish()]);
        copia.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        self.dev.poll(wgpu::Maintain::Wait);
        let v = bytemuck::cast_slice(&copia.slice(..).get_mapped_range()).to_vec();
        copia.unmap();
        v
    }

    pub fn ler(&self, alvo: &Alvo) -> Resultado {
        let accum = self.ler_buffer(&alvo.accum);
        let aux = self.ler_buffer(&alvo.aux);
        let mut r = Resultado { cor: vec![], albedo: vec![], normal: vec![], dist: vec![], costas: vec![] };
        for (i, a) in accum.iter().enumerate() {
            let k = 1.0 / a[3].max(1.0);
            let (al, no) = (aux[i * 2], aux[i * 2 + 1]);
            r.cor.push([a[0] * k, a[1] * k, a[2] * k]);
            r.albedo.push([al[0] * k, al[1] * k, al[2] * k]);
            r.normal.push([no[0] * k, no[1] * k, no[2] * k]);
            r.dist.push(al[3] * k);
            r.costas.push(no[3] * k);
        }
        r
    }
}

pub fn uniforme(cena: &Preparada, cam: &Camara, largura: u32, altura: u32, ressaltos: u32, limite: f32) -> Uniforme {
    let frente = normalizar(menos(cam.alvo, cam.pos));
    let mut direita = cruz(frente, [0.0, 1.0, 0.0]);
    if comprimento(direita) < 1e-5 {
        direita = [1.0, 0.0, 0.0];
    }
    let direita = normalizar(direita);
    let cima = cruz(direita, frente);
    let foco = if cam.foco > 0.0 { cam.foco } else { comprimento(menos(cam.alvo, cam.pos)).max(0.1) };
    let meia_a = (cam.fov.to_radians() / 2.0).tan() * foco;
    let meia_l = meia_a * largura as f32 / altura as f32;
    let ll = menos(menos(mais(cam.pos, por(frente, foco)), por(direita, meia_l)), por(cima, meia_a));
    let v4 = |a: V3, w: f32| [a[0], a[1], a[2], w];
    Uniforme {
        cam_o: v4(cam.pos, cam.abertura / 2.0),
        cam_ll: v4(ll, 0.0),
        cam_h: v4(por(direita, 2.0 * meia_l), 0.0),
        cam_v: v4(por(cima, 2.0 * meia_a), 0.0),
        cam_r: v4(direita, 0.0),
        cam_u: v4(cima, 0.0),
        dims: [largura, altura, 0, 1],
        cont: [cena.n_tris, cena.n_luzes, cena.n_emis, ressaltos],
        ceu: v4(cena.ceu, 0.0),
        chao: v4(cena.chao, cena.potencia),
        fundo: cena.fundo.map_or([0.0; 4], |f| v4(f, 1.0)),
        nevoa: v4(cena.nevoa_cor, cena.nevoa),
        sonda_o: [0.0, 0.0, 0.0, limite],
        sonda_p: [1.0, 1.0, 1.0, 0.0],
        sonda_n: [1, 1, 1, 0],
        faixa: [0, altura, cena.fisico as u32, 0],
    }
}
