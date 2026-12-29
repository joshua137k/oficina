#pragma once
#include "../math/Vec3.h"

namespace acoustics {

// Orientação da cabeça do ouvinte (Fase 5). So yaw (rodar a cabeça para os lados)
// e pitch (olhar para cima/baixo) - sem roll (inclinar a cabeça de lado), que tem
// efeito muito mais subtil na perceção espacial e não se justifica aqui.
struct HeadOrientation {
    float yawDeg = 0.0f;   // positivo = cabeça roda para a direita (relogio, visto de cima)
    float pitchDeg = 0.0f; // positivo = cabeça inclina para cima
};

// Transforma uma direção de CHEGADA em coordenadas de MUNDO para o referencial
// LOCAL da cabeça, dada a sua orientação atual. É isto que se deve chamar antes
// de HRTFDatabase::getInterpolated() sempre que a cabeça não estiver na
// orientação por omissão (a olhar para -Z).
//
// Intuição: se rodares a cabeça para a direita (yaw positivo), um som que estava
// à tua frente passa a estar relativamente à tua ESQUERDA (no teu referencial) -
// por isso aplicamos a rotação INVERSA da orientação da cabeça à direção do som.
Vec3 worldToHeadLocal(const Vec3& worldDirection, const HeadOrientation& head);

} // namespace acoustics
