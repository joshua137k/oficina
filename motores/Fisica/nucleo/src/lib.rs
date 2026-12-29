//! Motor de física 2D e 3D escrito do zero. Ver `docs/ESPECIFICACAO-v1.md`.
pub type Real = f64;
/// Índice que representa o mundo parado (em vez de um corpo).
pub const FIXO: usize = usize::MAX;

pub mod ar;
pub mod asa;
pub mod atomo;
pub mod calor;
pub mod campos;
pub mod central;
pub mod colisao2;
pub mod colisao3;
pub mod d2;
pub mod d3;
pub mod deformavel;
pub mod dominio;
pub mod eletrico;
pub mod fios;
pub mod fratura;
pub mod juntas2;
pub mod juntas3;
pub mod linear;
pub mod malha3;
pub mod mat;
pub mod motor;
pub mod motor3;
pub mod ode;
pub mod ondas;
pub mod otica;
pub mod particulas;
pub mod som;
pub mod veiculo;

/// Como o mundo troca rapidez por rigor.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Modo {
    /// Contacto suave com poucas iterações: tempo real.
    Jogo,
    /// Contacto duro resolvido até ao resíduo pedido.
    Preciso,
}
